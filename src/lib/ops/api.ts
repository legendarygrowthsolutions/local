import { OPS_PERMISSION_LABELS, type OpsPermission } from "@/contracts/festival";

/**
 * Fetch for the staff portal API. Unlike `lib/api/client`, the error keeps everything the server put
 * in `error` besides `code` and `message` (`state` on `stale_catalog`, `balance` / `shortBy` on
 * `insufficient_balance` ...), and a timeout or dropped connection is reported as status 0 so the
 * caller can tell "refused" from "not sure it went through".
 */
export class OpsApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;

export async function opsFetch<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, init.timeoutMs ?? TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  init.signal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError" && !timedOut) throw e;
    throw new OpsApiError(0, timedOut ? "timeout" : "offline", timedOut ? "The server took too long to answer." : "No connection to the server.");
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", onAbort);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // A success we couldn't read is as unknown as a dropped connection.
    if (res.ok) throw new OpsApiError(0, "bad_response", "Couldn't read the server's answer.");
  }
  if (!res.ok) {
    const { code, message, ...extra } = ((json as { error?: Record<string, unknown> } | null)?.error ?? {}) as { code?: string; message?: string } & Record<string, unknown>;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload on purpose: the session is gone
    if (res.status === 401 && typeof window !== "undefined") window.location.href = `/host/login?next=${encodeURIComponent(window.location.pathname)}`
    throw new OpsApiError(res.status, code ?? "error", message ?? "Something went wrong", extra);
  }
  return json as T;
}

/** `/api/ops/<listingId>/a/b` with each part encoded. */
export const opsPath = (listingId: string, ...parts: string[]) => ["/api/ops", listingId, ...parts].map((p, i) => (i === 0 ? p : encodeURIComponent(p))).join("/");

export const isOpsError = (e: unknown, code?: string): e is OpsApiError => e instanceof OpsApiError && (code === undefined || e.code === code);

/**
 * An error in words an operator can act on. A 403 names the permission the action needs (the
 * server's message doesn't), so they know what to ask the manager for.
 */
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const rs = (v: unknown) => `₹${num(v).toLocaleString("en-IN")}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A tap that took nothing (`no_credit`). At a gate (`extra.gate`) it is about today's entry; at a stall about
 * the stall's credit. No `asked` = the server refused before counting (the event isn't on today).
 */
export function noCreditWords(e: OpsApiError): string {
  const { gate, available, asked, amount, toBuy, balance } = e.extra;
  if (asked === undefined) return e.message || "Nothing can be used on this card today.";
  const have = num(available);
  const buying = amount !== undefined ? ` Buying ${num(toBuy)} needs ${rs(amount)}, the card has ${rs(balance)}.` : "";
  if (gate === true) {
    if (have > 0) return `Only ${plural(have, "entry", "entries")} for today on this card: ${num(asked)} asked for.${buying} Nobody was let in.`;
    return `No entry for today on this card.${buying} Send the guest to the box office.`;
  }
  if (have > 0) return `Only ${plural(have, "credit", "credits")} for this stall on the card: ${num(asked)} asked for.${buying} Nothing was taken.`;
  return buying ? `No credit for this stall on the card.${buying} Nothing was taken.` : "No credit for this stall on the card. The guest can buy one at the box office.";
}

/** Plain words for every code the staff API answers with. Codes not listed here fall back to the server's own message. */
const CODE_WORDS: Record<string, (e: OpsApiError) => string> = {
  not_staff: () => "You're not on this event's team. Ask the event manager to add your mobile number as staff.",
  stale_catalog: () => "Prices or options were just updated. Check the new total and confirm again.",
  idempotency_mismatch: () => "This device sent a mixed-up request. Start this step again.",
  request_in_progress: () => "The server is still working on this. Press Retry in a moment.",
  wallet_disabled: () => "Tap cards aren't switched on for this event, so cards can't be issued or topped up.",
  card_not_found: () => "This card hasn't been issued for this event.",
  card_exists: () => "That card is already issued for this event. Take a fresh card.",
  card_blocked: () => "This card is blocked. Send the guest to the help desk.",
  card_replaced: (e) => (e.extra.replacementUid ? `This card was replaced by card ${String(e.extra.replacementUid)}. Ask for the new card.` : "This card was replaced. Ask for the new card."),
  insufficient_balance: (e) => `Not enough on the card: ${rs(e.extra.balance)} available, short by ${rs(e.extra.shortBy)}.`,
  no_credit: noCreditWords,
  wrong_booth: () => "This booth can't do that. Pick the right booth at the top.",
  custom_amount_not_allowed: () => "This booth only charges for menu items, not typed amounts.",
  topup_too_small: (e) => `The smallest top-up is ${rs(e.extra.minTopup)}.`,
  topup_too_large: (e) => `The largest amount that can be added at once is ${rs(e.extra.maxTopup)}.`,
  max_balance: (e) => `A card can hold up to ${rs(e.extra.maxBalance)}. This one has room for ${rs(e.extra.room)}.`,
  fee_method_required: () => "Choose how the card fee was paid.",
  not_an_addon: () => "That can't be put on a card at this event.",
  not_card_guest: () => "Those add-ons belong to a different guest than this card.",
  not_valid_today: (e) => e.message || "That entry isn't for today.",
  booking_invalid: () => "That booking isn't confirmed (cancelled or not paid).",
  payment_due: (e) => `${rs(e.extra.amountDue)} is still to be paid on this booking. Collect it at the desk first.`,
  not_enough_left: (e) => (num(e.extra.remaining) > 0 ? `Only ${num(e.extra.remaining)} left to admit on this ticket.` : "Everyone on this ticket is already in."),
  not_refundable: () => "Only a charge or a used credit can be refunded.",
  already_refunded: () => "That was already refunded.",
  conflict: () => "The card was used at the same moment. Try again.",
  sold_out: (e) => e.message || "Sold out.",
  session_unavailable: (e) => e.message || "That day is no longer on sale.",
  pass_tier_unavailable: (e) => e.message || "That pass isn't on sale right now.",
  validation: (e) => `Something in the form isn't right: ${e.message}`,
  not_found: (e) => e.message || "Not found for this event.",
};

export function describeOpsError(e: unknown, permission?: OpsPermission): string {
  if (!(e instanceof OpsApiError)) return e instanceof Error ? e.message : "Something went wrong";
  if (CODE_WORDS[e.code]) return CODE_WORDS[e.code](e);
  if (e.status === 0) return e.code === "timeout" ? "The server took too long to answer. Check the connection." : "No connection. Check the Wi-Fi or mobile data on this device.";
  if (e.status === 401) return "You've been signed out. Sign in again.";
  if (e.status === 403) {
    if (/booth/i.test(e.message)) return `${e.message}. Pick one of your booths at the top, or ask the event manager.`;
    return permission ? `You're not allowed to do this. It needs the "${OPS_PERMISSION_LABELS[permission]}" permission: ask the event manager to switch it on for you.` : `${e.message}. Ask the event manager.`;
  }
  if (e.status >= 500) return "The server had a problem. Try again.";
  return e.message;
}
