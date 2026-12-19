import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkLogin } from "@/components/auth/work-login";
import { loginArea, safeNext } from "@/lib/login-path";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Organiser and staff sign in", robots: { index: false, follow: false } };

/**
 * `/host/login`: the one sign-in for everyone who works an event: organisers and their teams, event staff and
 * vendors, and tonite's own team on the way to `/admin`. After the code it goes to `next` when one was asked for;
 * otherwise to `/host`, whose guard sends people without a host console on by role (`noHostLanding`: staff to the
 * staff portal, superadmins to the admin, anyone else to apply). It sits outside the `(console)` group, so the
 * console's own guard doesn't run here.
 */
export default async function HostLoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const asked = safeNext((await searchParams).next, "/host");
  const next = loginArea(asked) === "guest" ? "/host" : asked;
  if (await getSessionUser()) redirect(next);
  const admin = next.startsWith("/admin");
  return (
    <WorkLogin
      area={admin ? "admin" : "work"}
      title={admin ? "Admin sign in" : "Organiser and staff sign in"}
      blurb={admin ? "For the tonite team." : "Run your events, bookings and counters. Use the number on your host account, or the one the organiser added to the team."}
      next={next}
    >
      {!admin && (
        <p>
          New to tonite? <Link href="/for-hosts" className="font-semibold text-brand">See how hosting works</Link>
        </p>
      )}
      <p>
        <Link href="/login" className="font-semibold text-brand">Booking tickets? Guest login</Link>
      </p>
    </WorkLogin>
  );
}
