import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { ServiceError } from "@/services/errors";
import { eventWorkspace } from "@/services/event-workspace";
import { EventWorkspaceNav } from "@/components/host/event-workspace-nav";

/** The event workspace: one event's bookings, check-in, reports, discounts, event tools and listing, under one header. */
export default async function EventWorkspaceLayout({ children, params }: LayoutProps<"/host/listings/[id]">) {
  const { id } = await params;
  const ctx = await requireHostPage(`/host/listings/${id}`);
  const data = await eventWorkspace(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    // A team member who wasn't given this event.
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  return (
    <>
      <EventWorkspaceNav data={data} />
      {children}
    </>
  );
}
