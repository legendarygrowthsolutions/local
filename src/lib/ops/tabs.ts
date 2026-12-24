import type { BoothType, EntryMode, OpsPermission } from "@/contracts/festival";

export type OpsTab = "boxoffice" | "tap" | "scan" | "issue" | "sell" | "topup" | "charge" | "use" | "menu" | "bills" | "transactions" | "lookup" | "shift" | "bill" | "orders" | "redeem";

export const TAB_LABEL: Record<OpsTab, string> = { boxoffice: "Box office", tap: "Entry", scan: "Scan", issue: "Issue card", sell: "Sell", topup: "Top up", charge: "Charge", use: "Use credit", menu: "Menu", bills: "Bills", transactions: "Transactions", lookup: "Card lookup", shift: "My shift", bill: "New order", orders: "Orders", redeem: "Use ticket" };

/**
 * The permission each screen's main action needs. The contract doesn't name one for using a credit,
 * loading credits, blocking or replacing a card, so these are the portal's choices (kept in one place):
 * use credit = `charge`; a stall's bills = `charge` (whoever bills there may look); the event's transactions = `topup` (counters that add balance); load credits / block / replace = `issue_card`.
 * "Use ticket" (an event stall taking its add-on from the ticket QR, at an event without tap cards) = `charge`, like using a credit.
 * "Orders" is the billing counter's own bills (`bill`) and, at a food stall, the orders the counter sent it: there it also opens for staff who keep the menu (`ORDERS_AT_STALL`).
 */
export const TAB_PERMISSION: Record<Exclude<OpsTab, "shift">, OpsPermission> = { boxoffice: "sell", tap: "scan", scan: "scan", issue: "issue_card", sell: "sell", topup: "topup", charge: "charge", use: "charge", menu: "menu", bills: "charge", transactions: "topup", lookup: "lookup", bill: "bill", orders: "bill", redeem: "charge" };
const ORDERS_AT_STALL: OpsPermission[] = ["charge", "menu", "bill"];
export const ACTION_PERMISSION = { loadCredits: "issue_card", block: "issue_card", replace: "issue_card", refund: "refund", compTopup: "comp_topup" } as const satisfies Record<string, OpsPermission>;

const BY_BOOTH: Record<BoothType, OpsTab[]> = {
  gate: ["scan", "issue", "topup", "transactions", "lookup"],
  desk: ["boxoffice", "scan", "issue", "sell", "transactions", "lookup"],
  topup: ["topup", "transactions", "lookup"],
  fnb: ["charge", "orders", "menu", "bills", "lookup"],
  activity: ["use", "redeem", "lookup"],
  billing: ["bill", "orders"],
};
/** No booth chosen (an event without booths, or a manager before any exist): everything that doesn't need a booth. */
const NO_BOOTH: OpsTab[] = ["scan", "boxoffice", "issue", "sell", "topup", "transactions", "lookup"];
/**
 * A gate follows how the event lets people in: tap the card for today's entry credit ("Entry"), scan the
 * ticket QR ("Scan"), or both with the card first.
 */
const gateTabs = (mode: EntryMode): OpsTab[] => [...(mode === "qr" ? [] : (["tap"] as OpsTab[])), ...(mode === "card" ? [] : (["scan"] as OpsTab[])), "issue", "topup", "transactions", "lookup"];
/** Switching the wallet off stops only issuing and topping up; cards already out keep working. */
const NEEDS_WALLET: OpsTab[] = ["issue", "topup"];
/** Screens that are only about tap cards: gone at an event that has none (wallet off and no card ever issued). */
const NEEDS_CARDS: OpsTab[] = ["tap", "charge", "use", "bills", "transactions", "lookup"];
/** Screens that stand in for a card screen at an event without cards: shown only there. */
const WITHOUT_CARDS: OpsTab[] = ["redeem"];
/** How the event runs, as far as the tab row cares. `cardsInUse` left out = yes (events before the switch existed). */
export interface TabSetup { walletEnabled: boolean; entryMode?: EntryMode; cardsInUse?: boolean; /** The event has a billing counter: food stalls get its orders. */ foodCounter?: boolean }

/**
 * Screens for this booth type that the operator's permissions allow, in order. "My shift" (money to hand
 * over) is last, except at a food stall: stalls take no money and Bills lists what they sold. It stays
 * there only when the operator has no other screen, so the portal is never empty.
 */
export function tabsFor(boothType: BoothType | null, permissions: OpsPermission[], setup: TabSetup | boolean, entryModeArg: EntryMode = "qr"): OpsTab[] {
  const { walletEnabled, entryMode = entryModeArg, cardsInUse = true, foodCounter = false } = typeof setup === "boolean" ? { walletEnabled: setup } : setup;
  // No cards: a gate can only scan, whatever the entry setting says.
  const base = boothType === "gate" ? gateTabs(cardsInUse ? entryMode : "qr") : boothType ? BY_BOOTH[boothType] : NO_BOOTH;
  const may = (t: OpsTab) => (t === "orders" && boothType === "fnb" ? ORDERS_AT_STALL.some((p) => permissions.includes(p)) : permissions.includes(TAB_PERMISSION[t as Exclude<OpsTab, "shift">]));
  const allowed = base.filter((t) => t !== "shift" && may(t) && (walletEnabled || !NEEDS_WALLET.includes(t)) && (cardsInUse || !NEEDS_CARDS.includes(t)) && (!cardsInUse || !WITHOUT_CARDS.includes(t)) && (t !== "orders" || boothType !== "fnb" || foodCounter));
  return boothType === "fnb" && allowed.length ? allowed : [...allowed, "shift"];
}

/**
 * The booths to offer in the counter picker. Booths someone was assigned to are all theirs. Someone allowed at every booth
 * gets only those with something for them to do (a cashier isn't offered the gate): a booth where looking up a card is all
 * they could do doesn't count. Never empty when they have booths at all.
 */
export function usableBooths<B extends { type: BoothType }>(booths: B[], me: { permissions: OpsPermission[]; boothIds: string[] | null }, setup: TabSetup): B[] {
  if (me.boothIds !== null) return booths;
  const usable = booths.filter((b) => tabsFor(b.type, me.permissions, setup).some((t) => t !== "shift" && t !== "lookup"));
  return usable.length ? usable : booths;
}

/**
 * Whether to offer Refund on something sold at `boothId`: with the `refund` or `topup` permission anywhere,
 * and with `charge` at a booth this operator works (`workBoothIds`: the booths in their portal state).
 * The server decides; this only hides a button that would be refused.
 */
export const mayRefund = (permissions: OpsPermission[], workBoothIds: string[], boothId: string | null | undefined) =>
  permissions.includes("refund") || permissions.includes("topup") || (permissions.includes("charge") && !!boothId && workBoothIds.includes(boothId));

/** Who sees a booth's own stats: whoever does that booth's work. Looking up cards alone isn't enough. */
const BOOTH_STATS: Record<BoothType, OpsPermission[]> = {
  gate: ["scan", "issue_card", "topup"],
  desk: ["sell", "scan", "issue_card"],
  topup: ["topup"],
  fnb: ORDERS_AT_STALL,
  activity: ["charge"],
  billing: ["bill"],
};
/** Whether to offer this booth's own stats (the server checks the same, and that they work at the booth). `stats` covers every booth. */
export const seesBoothStats = (type: BoothType, permissions: OpsPermission[]) => permissions.includes("stats") || BOOTH_STATS[type].some((p) => permissions.includes(p));
