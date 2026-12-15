"use client";

import { createContext, useContext } from "react";
import type { OpsBookingView } from "@/contracts/festival";
import type { OpsTab } from "@/lib/ops/tabs";

/** Where the portal is, plus what the screen was opened with (a scanned guest, a tapped card). */
export type OpsView =
  | { tab: "scan"; code?: string }
  /** The box office, opened on a guest (from a scan) or with something to look up (a typed or scanned code, a number). */
  | { tab: "boxoffice"; guest?: OpsBookingView | null; query?: string }
  /** An entry gate that taps cards; `uid` = a card read before the screen was open. */
  | { tab: "tap"; uid?: string }
  | { tab: "issue"; guest?: OpsBookingView | null; uid?: string }
  | { tab: "sell"; guest?: OpsBookingView | null }
  | { tab: "topup"; uid?: string }
  | { tab: "lookup"; uid?: string }
  /** An event stall at an event without tap cards; `code` = a ticket read before the screen was open. */
  | { tab: "redeem"; code?: string }
  | { tab: "charge" | "use" | "menu" | "bills" | "transactions" | "shift" | "bill" | "orders" };

export interface OpsNav {
  view: OpsView;
  /** Tabs shown for this booth and these permissions. */
  tabs: OpsTab[];
  go(view: OpsView): void;
  /** The first tab: where "Done" leads. */
  home(): void;
}

const Ctx = createContext<OpsNav | null>(null);
export const OpsNavProvider = Ctx.Provider;
export function useOpsNav() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOpsNav outside the portal");
  return v;
}
