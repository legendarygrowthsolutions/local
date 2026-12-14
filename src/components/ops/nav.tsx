"use client";

import { createContext, useContext } from "react";
import type { OpsBookingView } from "@/contracts/festival";
import type { OpsTab } from "@/lib/ops/tabs";

/** Where the portal is, plus what the screen was opened with (a scanned guest, a tapped card). */
export type OpsView =
  | { tab: "scan"; code?: string }
  | { tab: "issue"; guest?: OpsBookingView | null; uid?: string }
  | { tab: "sell"; guest?: OpsBookingView | null }
  | { tab: "topup"; uid?: string }
  | { tab: "lookup"; uid?: string }
  | { tab: "charge" | "use" | "menu" | "bills" | "transactions" | "shift" };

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
