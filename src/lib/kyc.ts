import type { Host } from "@/contracts";

/**
 * Whether a host must have PAN and bank details verified before selling. Hosts our team has approved don't (decision
 * 2026-12-31): they can sell straight away and add the documents later, before their payouts. Quick organiser accounts
 * (`standalone`: private events, live at once with nobody reviewing them) still do, because their guests' money comes
 * into tonite's own Razorpay account.
 */
export const needsKycToSell = (host: Pick<Host, "mode"> & { kycStatus: string }) => host.mode === "standalone" && host.kycStatus !== "verified";
