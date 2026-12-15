import { notFound, redirect } from "next/navigation";
import { requireHostPage } from "@/lib/host-session";
import { repo } from "@/repositories";
import { ServiceError } from "@/services/errors";
import { eventWorkspace } from "@/services/event-workspace";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

/** `/host/listings/[id]`: opens the event's first tab the member can use (live stats for multi-day events). */
export default async function EventWorkspaceHome({ params }: PageProps<"/host/listings/[id]">) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}`);
  // A venue opens straight in its editor (which checks access itself).
  const venue = await repo.venues.byId(id);
  if (venue && venue.hostId === ctx.host.id) redirect(`/host/listings/${urlId(id)}/edit`);
  const data = await eventWorkspace(ctx, id).catch((e) => {
    if (e instanceof ServiceError && e.status === 404) notFound();
    if (e instanceof ServiceError && e.status === 403) redirect("/host?denied=1");
    throw e;
  });
  const first = data.tabs[0];
  redirect(first ? `/host/listings/${urlId(id)}${first.suffix}` : "/host?denied=1");
}
