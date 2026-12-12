import { redirect } from "next/navigation";
import { OpsEvents } from "@/components/ops/events";
import { getSessionUser } from "@/lib/session";

/** `/ops`: the events I can work. `?pick=1` shows the list even when there is only one. */
export default async function OpsHome({ searchParams }: { searchParams: Promise<{ pick?: string }> }) {
  if (!(await getSessionUser())) redirect(`/login?next=${encodeURIComponent("/ops")}`);
  const { pick } = await searchParams;
  return <OpsEvents pick={pick === "1"} />;
}
