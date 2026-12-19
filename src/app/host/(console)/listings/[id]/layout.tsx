import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { repo } from "@/repositories";
import { ServiceError } from "@/services/errors";
import { eventWorkspace } from "@/services/event-workspace";
import { EventWorkspaceNav } from "@/components/host/event-workspace-nav";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";
import { resolveOpsContext } from "@/services/festival/ops-context";

/** The event workspace: one event's bookings, check-in, reports, discounts, event tools and listing, under one header. */
export default async function EventWorkspaceLayout({ children, params }: LayoutProps<"/host/listings/[id]">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}`);
  // A venue has no event workspace, only its editor: show that without the event header.
  const venue = await repo.venues.byId(id);
  if (venue && venue.hostId === ctx.host.id) return <>{children}</>;
  const data = await eventWorkspace(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A team member who wasn't given this event.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  // Someone who can also work this event's staff portal (event tools on, and a manager's role or a staff place) can switch to it here.
  const ops = await resolveOpsContext(ctx.user, id).catch(() => null);
  return (
    <>
      <EventWorkspaceNav data={data} opsHref={ops ? `/ops/${urlId(id)}` : null} />
      {children}
    </>
  );
}
