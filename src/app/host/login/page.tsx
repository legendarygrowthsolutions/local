import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkLogin } from "@/components/auth/work-login";
import { loginArea, safeNext } from "@/lib/login-path";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Organiser sign in", robots: { index: false, follow: false } };

/**
 * `/host/login`: sign-in for organisers and their teams, and for tonite's own team on the way to `/admin`.
 * It sits outside the `(console)` group, so the console's own guard doesn't run here.
 */
export default async function HostLoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const asked = safeNext((await searchParams).next, "/host");
  const next = loginArea(asked) === "host" ? asked : "/host";
  if (await getSessionUser()) redirect(next);
  const admin = next.startsWith("/admin");
  return (
    <WorkLogin
      area={admin ? "admin" : "organisers"}
      title={admin ? "Admin sign in" : "Organiser sign in"}
      blurb={admin ? "For the tonite team." : "Manage your events, bookings and payouts. Use the number on your host account or team invite."}
      next={next}
      onboardNew={!admin}
    >
      {!admin && (
        <p>
          New to tonite? <Link href="/for-hosts" className="font-semibold text-brand">See how hosting works</Link>
        </p>
      )}
      <p>
        <Link href="/ops/login" className="font-semibold text-brand">Event staff sign in</Link>
        {" · "}
        <Link href="/login" className="font-semibold text-brand">Booking tickets? Guest login</Link>
      </p>
    </WorkLogin>
  );
}
