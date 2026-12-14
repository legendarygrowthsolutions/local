import type { BoothType, EntryMode, OpsPermission } from "@/contracts/festival";

export type OpsTab = "boxoffice" | "tap" | "scan" | "issue" | "sell" | "topup" | "charge" | "use" | "menu" | "bills" | "transactions" | "lookup" | "shift";

export const TAB_LABEL: Record<OpsTab, string> = { boxoffice: "Box office", tap: "Entry", scan: "Scan", issue: "Issue card", sell: "Sell", topup: "Top up", charge: "Charge", use: "Use credit", menu: "Menu", bills: "Bills", transactions: "Transactions", lookup: "Card lookup", shift: "My shift" };

/**
 * The permission each screen's main action needs. The contract doesn't name one for using a credit,
 * loading credits, blocking or replacing a card, so these are the portal's choices (kept in one place):
 * use credit = `charge`; a stall's bills = `charge` (whoever bills there may look); the event's transactions = `topup` (counters that add balance); load credits / block / replace = `issue_card`.
 */
export const TAB_PERMISSION: Record<Exclude<OpsTab, "shift">, OpsPermission> = { boxoffice: "sell", tap: "scan", scan: "scan", issue: "issue_card", sell: "sell", topup: "topup", charge: "charge", use: "charge", menu: "menu", bills: "charge", transactions: "topup", lookup: "lookup" };
export const ACTION_PERMISSION = { loadCredits: "issue_card", block: "issue_card", replace: "issue_card", refund: "refund", compTopup: "comp_topup" } as const satisfies Record<string, OpsPermission>;

const BY_BOOTH: Record<BoothType, OpsTab[]> = {
  gate: ["scan", "issue", "topup", "transactions", "lookup"],
  desk: ["boxoffice", "scan", "issue", "sell", "transactions", "lookup"],
  topup: ["topup", "transactions", "lookup"],
  fnb: ["charge", "menu", "bills", "lookup"],
  activity: ["use", "lookup"],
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

/**
 * Screens for this booth type that the operator's permissions allow, in order. "My shift" (money to hand
 * over) is last, except at a food stall: stalls take no money and Bills lists what they sold. It stays
 * there only when the operator has no other screen, so the portal is never empty.
 */
export function tabsFor(boothType: BoothType | null, permissions: OpsPermission[], walletEnabled: boolean, entryMode: EntryMode = "qr"): OpsTab[] {
  const base = boothType === "gate" ? gateTabs(entryMode) : boothType ? BY_BOOTH[boothType] : NO_BOOTH;
  const allowed = base.filter((t) => t !== "shift" && permissions.includes(TAB_PERMISSION[t as Exclude<OpsTab, "shift">]) && (walletEnabled || !NEEDS_WALLET.includes(t)));
  return boothType === "fnb" && allowed.length ? allowed : [...allowed, "shift"];
}

/**
 * Whether to offer Refund on something sold at `boothId`: with the `refund` or `topup` permission anywhere,
 * and with `charge` at a booth this operator works (`workBoothIds`: the booths in their portal state).
 * The server decides; this only hides a button that would be refused.
 */
export const mayRefund = (permissions: OpsPermission[], workBoothIds: string[], boothId: string | null | undefined) =>
  permissions.includes("refund") || permissions.includes("topup") || (permissions.includes("charge") && !!boothId && workBoothIds.includes(boothId));
