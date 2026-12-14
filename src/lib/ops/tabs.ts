import type { BoothType, OpsPermission } from "@/contracts/festival";

export type OpsTab = "scan" | "issue" | "sell" | "topup" | "charge" | "use" | "menu" | "lookup" | "shift";

export const TAB_LABEL: Record<OpsTab, string> = { scan: "Scan", issue: "Issue card", sell: "Sell", topup: "Top up", charge: "Charge", use: "Use credit", menu: "Menu", lookup: "Card lookup", shift: "My shift" };

/**
 * The permission each screen's main action needs. The contract doesn't name one for using a credit,
 * loading credits, blocking or replacing a card, so these are the portal's choices (kept in one place):
 * use credit = `charge`; load credits / block / replace = `issue_card`.
 */
export const TAB_PERMISSION: Record<Exclude<OpsTab, "shift">, OpsPermission> = { scan: "scan", issue: "issue_card", sell: "sell", topup: "topup", charge: "charge", use: "charge", menu: "menu", lookup: "lookup" };
export const ACTION_PERMISSION = { loadCredits: "issue_card", block: "issue_card", replace: "issue_card", refund: "refund", compTopup: "comp_topup" } as const satisfies Record<string, OpsPermission>;

const BY_BOOTH: Record<BoothType, OpsTab[]> = {
  gate: ["scan", "issue", "topup", "lookup"],
  desk: ["scan", "issue", "sell", "lookup"],
  topup: ["topup", "lookup"],
  fnb: ["charge", "menu", "lookup"],
  activity: ["use", "lookup"],
};
/** No booth chosen (an event without booths, or a manager before any exist): everything that doesn't need a booth. */
const NO_BOOTH: OpsTab[] = ["scan", "issue", "sell", "topup", "lookup"];
/** Switching the wallet off stops only issuing and topping up; cards already out keep working. */
const NEEDS_WALLET: OpsTab[] = ["issue", "topup"];

/** Screens for this booth type that the operator's permissions allow, in order. "My shift" is always last. */
export function tabsFor(boothType: BoothType | null, permissions: OpsPermission[], walletEnabled: boolean): OpsTab[] {
  const base = boothType ? BY_BOOTH[boothType] : NO_BOOTH;
  const allowed = base.filter((t) => t !== "shift" && permissions.includes(TAB_PERMISSION[t as Exclude<OpsTab, "shift">]) && (walletEnabled || !NEEDS_WALLET.includes(t)));
  return [...allowed, "shift"];
}
