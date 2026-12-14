import "server-only";
import type { HostPermission, Listing } from "@/contracts";
import { repo } from "@/repositories";
import { notFound } from "./errors";
import { assertOperate, forbidden, hostTargets, inScope, type HostContext } from "./host";
import { isFestival } from "./festival/config";

/**
 * The event workspace (`/host/listings/[id]/…`): everything for one event in one place. Each tab is a
 * page of its own that checks its permission on the server; this decides which tabs to show, and the
 * events the switcher offers (only those the member has access to).
 */

type ListingStatus = Listing["status"];

export type WorkspaceTabKey = "stats" | "bookings" | "checkin" | "reports" | "discounts" | "setup" | "edit";

export interface WorkspaceTab {
  key: WorkspaceTabKey;
  label: string;
  /** Path after `/host/listings/<id>`, e.g. "/bookings". */
  suffix: string;
}

export interface EventWorkspace {
  event: { id: string; title: string; status: ListingStatus; festival: boolean };
  /** The member's events, for the switcher. */
  events: { id: string; title: string; status: ListingStatus }[];
  tabs: WorkspaceTab[];
}

const has = (ctx: HostContext, ...ps: HostPermission[]) => ps.some((p) => ctx.perms.has(p));

export async function eventWorkspace(ctx: HostContext, listingId: string): Promise<EventWorkspace> {
  assertOperate(ctx);
  const listing = await repo.listings.byId(listingId);
  if (!listing || listing.hostId !== ctx.host.id) throw notFound("Event not found");
  if (!inScope(ctx, listingId)) throw forbidden("You don't have access to this event");

  const [{ listings }, template, sessions] = await Promise.all([hostTargets(ctx), repo.templates.byId(listing.templateId), repo.listings.sessions([listing.id])]);
  const festival = isFestival(listing);
  // Same rule as the Event tools icon on the Listings page: ticketed events with dates, or any event that already has them.
  const toolsApply = !!listing.festival || (template?.bookingMode === "ticketed" && sessions.length > 0);

  const tabs: WorkspaceTab[] = [];
  if (festival && has(ctx, "reports", "event_setup")) tabs.push({ key: "stats", label: "Live stats", suffix: "/festival/stats" });
  if (has(ctx, "bookings")) tabs.push({ key: "bookings", label: "Bookings", suffix: "/bookings" });
  if (has(ctx, "checkin")) tabs.push({ key: "checkin", label: "Check-in", suffix: "/checkin" });
  if (has(ctx, "reports")) tabs.push({ key: "reports", label: "Reports", suffix: "/reports" });
  if (has(ctx, "discounts")) tabs.push({ key: "discounts", label: "Discounts", suffix: "/discounts" });
  if (toolsApply && has(ctx, "event_setup")) tabs.push({ key: "setup", label: "Event tools", suffix: "/festival" });
  if (has(ctx, "listings")) tabs.push({ key: "edit", label: "Edit listing", suffix: "/edit" });

  return {
    event: { id: listing.id, title: listing.title, status: listing.status, festival },
    events: listings.map((l) => ({ id: l.id, title: l.title, status: l.status })).sort((a, b) => a.title.localeCompare(b.title)),
    tabs,
  };
}
