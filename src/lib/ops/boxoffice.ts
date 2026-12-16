import { entryOnCard, type EntryMode, type OpsBookingView, type OpsCardView, type OpsEntitlementView, type WalletMethod } from "@/contracts/festival";
import { tagLabel } from "@/lib/discounts/engine";
import { isMobile } from "./lookup";

/**
 * The box office screen's decisions, kept pure so they can be tested: what a guest holds and what of it
 * can go onto a tap card, the credits payload, what a tapped card is to this guest, and receipt lines.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What the operator typed or scanned (a booking ID in any form, or a mobile number): the shared reading in ./lookup. */
export { readQuery, type LookupQuery } from "./lookup";

export const isPhone = (p: string | null | undefined) => isMobile(p);

/**
 * Why a guest found by their booking can't be served at card issue or a counter sale (worded as the gate words it),
 * or null when they can: only a confirmed or checked-in booking stands for a guest. `status` is the found booking's.
 */
export function guestRefusal(status: string): string | null {
  if (status === "confirmed" || status === "checked_in") return null;
  if (status === "cancelled" || status === "refunded") return "This booking was cancelled";
  if (status === "no_show") return "This booking was marked as a no-show";
  return "This booking isn't paid for yet";
}

/** Where one thing the guest bought stands. */
export type HoldingState =
  /** Bought, not on a card yet, and it can go on one. */
  | "to_card"
  /** Entry that stays on the booking QR (entry mode "qr", or an undated pass entry). */
  | "on_qr"
  /** Nothing left: used, entered, or already on a card. */
  | "done";

export interface Holding {
  id: string;
  /** The booking it came with (a guest can hold several). */
  bookingId: string;
  kind: "entry" | "addon";
  label: string;
  dayLabel: string | null;
  qty: number;
  used: number;
  remaining: number;
  validToday: boolean;
  state: HoldingState;
}

/** Entry can go on a card only in "card" / "both" mode and only when it is for one day; add-ons always can. */
export const canGoOnCard = (e: Pick<OpsEntitlementView, "kind" | "sessionId">, mode: EntryMode) => (e.kind === "addon" ? true : entryOnCard(mode) && !!e.sessionId);

/** Everything the guest holds, entry first, each marked with where it stands. */
export function holdings(guest: Pick<OpsBookingView, "entries" | "addons"> | null | undefined, mode: EntryMode): Holding[] {
  if (!guest) return [];
  return [...guest.entries, ...guest.addons].map((e) => ({
    id: e.id,
    bookingId: e.bookingId,
    kind: e.kind,
    label: e.label,
    dayLabel: e.dayLabel,
    qty: e.qty,
    used: e.used,
    remaining: e.remaining,
    validToday: e.validToday,
    state: e.remaining <= 0 ? "done" : canGoOnCard(e, mode) ? "to_card" : "on_qr",
  }));
}

/** The units that can be put on a card right now. */
export const loadable = (guest: Pick<OpsBookingView, "entries" | "addons"> | null | undefined, mode: EntryMode) => holdings(guest, mode).filter((h) => h.state === "to_card");

export type Picks = Record<string, number>;

/** The default: everything on one card. */
export const allPicks = (lines: Pick<Holding, "id" | "remaining">[]): Picks => Object.fromEntries(lines.map((l) => [l.id, l.remaining]));

/** Picks against a refreshed guest: lines that are gone dropped, each capped at what is left. */
export function clampPicks(picks: Picks, lines: Pick<Holding, "id" | "remaining">[]): Picks {
  const out: Picks = {};
  for (const l of lines) out[l.id] = Math.max(0, Math.min(picks[l.id] ?? 0, l.remaining));
  return out;
}

/** The `loadCredits` / `credits` payload: only lines with something picked, never more than is left. At most 20 (the API's limit). */
export function creditPicks(picks: Picks, lines: Pick<Holding, "id" | "remaining">[]): { entitlementId: string; qty: number }[] {
  return lines
    .map((l) => ({ entitlementId: l.id, qty: Math.max(0, Math.min(Math.floor(picks[l.id] ?? 0), l.remaining, 50)) }))
    .filter((p) => p.qty > 0)
    .slice(0, 20);
}

/** A booking still owes money: nothing from it can go on a card, so take its lines off the picks. */
export const dropBooking = (picks: Picks, lines: Pick<Holding, "id" | "bookingId">[], bookingId: string): Picks => ({ ...picks, ...Object.fromEntries(lines.filter((l) => l.bookingId === bookingId).map((l) => [l.id, 0])) });

export const pickedCount = (picks: Picks, lines: Pick<Holding, "id" | "remaining">[]) => creditPicks(picks, lines).reduce((s, p) => s + p.qty, 0);

/** What a tapped card is to the guest at the counter. */
export type TappedCard =
  | { kind: "new"; uid: string }
  | { kind: "own"; uid: string; card: OpsCardView }
  | { kind: "unusable"; uid: string; card: OpsCardView; status: "blocked" | "replaced" }
  /** Linked to another guest of this event. `name` = whose it is, when known. */
  | { kind: "other"; uid: string; card: OpsCardView; name: string | null };

/**
 * `card` = the lookup's answer (null when the card isn't issued here: a fresh card). A card with no
 * guest behind it yet counts as the guest's own: loading onto it links it to them (the server decides).
 */
export function classifyTap(uid: string, card: OpsCardView | null, guest: Pick<OpsBookingView, "bookingIds" | "cards"> | null): TappedCard {
  if (!card) return { kind: "new", uid };
  if (card.card.status !== "active") return { kind: "unusable", uid, card, status: card.card.status };
  const mine = !!guest && (guest.cards.some((c) => c.id === card.card.id) || (card.booking?.bookingIds ?? []).some((id) => guest.bookingIds.includes(id)) || (!!card.card.bookingId && guest.bookingIds.includes(card.card.bookingId)));
  if (mine || (!card.booking && !card.card.bookingId && !card.card.userId)) return { kind: "own", uid, card };
  return { kind: "other", uid, card, name: card.booking?.name ?? card.card.holderName ?? null };
}

/** Money collected when linking a NEW card: the card fee plus starting money, 0 when complimentary. */
export const issueTotal = (fee: number, topup: number, method: WalletMethod) => (method === "complimentary" ? 0 : r2(fee + topup));

/** Is the tag (a key, as `state.memberTags` has it) on this guest (whose `memberTags` are labels)? */
export const hasTag = (guest: Pick<OpsBookingView, "memberTags"> | null | undefined, key: string) => !!guest?.memberTags.includes(tagLabel(key));

export interface ReceiptLine { name: string; qty: number; unitPrice: number }

/** Receipt lines for linking a card: the fee, the starting money, then each credit put on it (already paid: 0). */
export function linkReceiptLines(o: { fee: number; topup: number; loaded: { label: string; dayLabel: string | null; qty: number }[]; comp: boolean }): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  if (o.fee > 0) lines.push({ name: "Card fee", qty: 1, unitPrice: o.comp ? 0 : o.fee });
  if (o.topup > 0) lines.push({ name: "Added to card", qty: 1, unitPrice: o.comp ? 0 : o.topup });
  for (const l of o.loaded) if (l.qty > 0) lines.push({ name: `${l.label} · ${l.dayLabel ?? "any day"} (on card)`, qty: l.qty, unitPrice: 0 });
  return lines;
}

/** The credits on a card worth showing, entry first. */
export function cardCredits(card: Pick<OpsCardView, "credits">) {
  return card.credits.filter((c) => c.balance > 0).sort((a, b) => Number(!!b.entry) - Number(!!a.entry));
}
