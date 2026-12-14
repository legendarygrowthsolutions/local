import { entryOnCard, type EntryMode, type OpsBookingView, type OpsCardView, type OpsEntitlementView, type OpsScanResult, type OpsUseCreditResult } from "@/contracts/festival";
import { describeOpsError, noCreditWords, type OpsApiError } from "./api";

/**
 * Words for the tap screens (entry gate and event stall) and for what can go on, or sits on, a card.
 * Pure, so the copy is tested without a browser.
 */

export type TapKind = "gate" | "stall";
export interface TapWhere {
  kind: TapKind;
  /** The stall's item ("Go-Karting"); unused at a gate. */
  item: string;
  /** Today's session ("Day 1"); null outside the event days. */
  todayLabel: string | null;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));

/** Title and line for a refused tap, in words the operator can repeat to the guest. */
export function tapRefusal(error: OpsApiError, at: TapWhere): { title: string; sub: string } {
  const gate = at.kind === "gate";
  switch (error.code) {
    case "no_credit": {
      // Refused before anything was counted: the event isn't on today.
      if (error.extra.asked === undefined || (gate && !at.todayLabel)) return { title: gate ? "Event not on today" : `No ${at.item} today`, sub: gate ? "Nobody can be let in today: the event isn't on." : noCreditWords(error) };
      const have = num(error.extra.available);
      const asked = num(error.extra.asked);
      const buying = error.extra.amount !== undefined;
      if (gate) {
        if (have > 0) return { title: `Only ${count(have, "entry", "entries")} left today`, sub: buying ? noCreditWords(error) : `${asked} asked for, this card holds ${have} for ${at.todayLabel}. Let ${have} in, or send the rest to the box office. Nobody was let in.` };
        return { title: "No entry for today", sub: buying ? noCreditWords(error) : `This card has no entry for ${at.todayLabel}. Send the guest to the box office to buy one.` };
      }
      if (buying) return { title: `Not enough money for ${at.item}`, sub: noCreditWords(error) };
      if (have > 0) return { title: `Only ${count(have, "credit", "credits")} for ${at.item}`, sub: noCreditWords(error) };
      return { title: `No ${at.item} credit`, sub: "This card has no credit for this stall. The guest can buy one at the box office." };
    }
    case "card_not_found":
      return { title: "Card not issued", sub: "This card hasn't been issued for this event. Send the guest to the box office." };
    case "card_blocked":
      return { title: "Card blocked", sub: describeOpsError(error) };
    case "card_replaced":
      return { title: "Card replaced", sub: describeOpsError(error) };
    case "wrong_booth":
      return { title: "Wrong booth", sub: error.message ? `${error.message}.`.replace(/\.\.$/, ".") : describeOpsError(error) };
    default:
      return { title: gate ? "Not let in" : "Not used", sub: describeOpsError(error, gate ? "scan" : "charge") };
  }
}

/** What a tap took, for the green panel; `sent` = the quantity this device asked for (older servers leave out `taken`). */
export function tapSuccess(result: OpsUseCreditResult, at: TapWhere & { itemKey?: string | null }, sent: number): { title: string; left: string } {
  const qty = result.taken?.qty ?? sent;
  if (at.kind === "gate") {
    const left = result.taken?.leftToday ?? result.credits.filter((c) => c.entry && c.validToday).reduce((s, c) => s + c.balance, 0);
    return {
      title: ["Entry OK", count(qty, "person", "people"), at.todayLabel].filter(Boolean).join(" · "),
      left: left > 0 ? `${count(left, "more entry", "more entries")} on this card for today` : "No more entries on this card for today",
    };
  }
  const left = result.taken?.leftToday ?? result.credits.filter((c) => c.itemKey === at.itemKey && c.validToday).reduce((s, c) => s + c.balance, 0);
  return { title: `${qty} × ${at.item} used`, left: `${count(left, "credit", "credits")} left` };
}

/** "Entry · Day 2" for an entry, "Go-Karting · any day" for an add-on: one line of what a guest bought. */
export function heldLine(e: Pick<OpsEntitlementView, "kind" | "label" | "dayLabel">): string {
  return e.kind === "entry" ? `Entry · ${e.dayLabel ?? "any day"}` : `${e.label} · ${e.dayLabel ?? "any day"}`;
}

type Credit = OpsCardView["credits"][number];
/** A credit on a card: "Entry · Day 2 × 3" for admission, "3 × Go-Karting · any day" for an add-on. */
export function creditLine(c: Pick<Credit, "entry" | "label" | "dayLabel" | "balance">): string {
  return c.entry ? `Entry · ${c.dayLabel ?? "any day"} × ${c.balance}` : `${c.balance} × ${c.label} · ${c.dayLabel ?? "any day"}`;
}

/** Credits with something on them, entry first. */
export const heldCredits = (credits: Credit[]) => credits.filter((c) => c.balance > 0).sort((a, b) => Number(!!b.entry) - Number(!!a.entry));

/**
 * What of a guest's bookings can still go onto a card: add-ons with units left, and, when entry is on the card at
 * this event, dated entries with units left. Entries first.
 */
export function loadableFor(guest: Pick<OpsBookingView, "entries" | "addons"> | null | undefined, mode: EntryMode): OpsEntitlementView[] {
  if (!guest) return [];
  const entries = entryOnCard(mode) ? guest.entries.filter((e) => e.remaining > 0 && !!e.sessionId) : [];
  return [...entries, ...guest.addons.filter((a) => a.remaining > 0)];
}

const SCAN: Record<OpsScanResult["verdict"], { tone: "ok" | "bad" | "warn"; title: string; sub?: string }> = {
  ok: { tone: "ok", title: "OK to enter" },
  used: { tone: "warn", title: "Already in" },
  no_entry_today: { tone: "bad", title: "No entry for today" },
  invalid: { tone: "bad", title: "Not valid" },
};

/**
 * The panel for a ticket scan. When entry is on the card only, a valid ticket doesn't let anyone in: it is an amber
 * "put it on a card" instead of a green "OK to enter". `sub` left out = the server's message.
 */
export function scanPanel(verdict: OpsScanResult["verdict"], mode: EntryMode, hasEntryToday = false): { tone: "ok" | "bad" | "warn"; title: string; sub?: string } {
  // The server answers `no_entry_today` with today's entry still to collect: it goes on a card at the box office.
  if (mode === "card" && verdict === "no_entry_today" && hasEntryToday) return { tone: "warn", title: "Collect at the Box Office" };
  if (mode === "card" && verdict === "ok") return { tone: "warn", title: "Put entry on a card", sub: "The ticket QR doesn't let anyone in at this event. Entry goes on the tap card at the box office." };
  if (mode === "card" && verdict === "used") return { tone: "warn", title: "Nothing left to put on a card today", sub: "Today's entry is already used or on a card. If they have a card, tap it at the gate." };
  if (mode === "both" && verdict === "used") return { tone: "warn", title: "Already in or on a card" };
  return SCAN[verdict];
}
