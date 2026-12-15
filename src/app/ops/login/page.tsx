import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkLogin } from "@/components/auth/work-login";
import { loginArea, safeNext } from "@/lib/login-path";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Staff sign in", robots: { index: false, follow: false } };

/** `/ops/login`: sign-in for event staff (gate, box office, stalls, counters). Goes back to `next` when it is in the staff portal. */
export default async function OpsLoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const asked = safeNext((await searchParams).next, "/ops");
  const next = loginArea(asked) === "staff" ? asked : "/ops";
  if (await getSessionUser()) redirect(next);
  return (
    <WorkLogin area="staff" title="Staff sign in" blurb="Use the mobile number the organiser added to the event team." next={next}>
      <p>Not on the team yet? Ask the organiser to add your number under Event tools, Staff.</p>
      <p>
        <Link href="/host/login" className="font-semibold text-brand">Organiser sign in</Link>
        {" · "}
        <Link href="/login" className="font-semibold text-brand">Booking tickets? Guest login</Link>
      </p>
    </WorkLogin>
  );
}
