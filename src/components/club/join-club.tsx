"use client";

import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import type { ClubStatus } from "@/contracts";
import { api } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { CLUB_CONSENT, CLUB_NAME, CLUB_PITCH } from "@/lib/club";
import { cn } from "@/lib/utils";

type Source = "join_page" | "booking_done";

/** Join / leave state for tonite membership. Signed-out visitors are sent to log in and come back here. */
function useClub(initial: boolean) {
  const [member, setMember] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (method: "POST" | "DELETE", body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<ClubStatus>("/api/me/club", { method, body });
      setMember(r.member);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { member, busy, error, join: (source: Source, bookingId?: string) => run("POST", { source, bookingId: bookingId ?? null }), leave: () => run("DELETE") };
}

/** The panel on /join: Join button with the consent line, or "You're in" with a way to leave. */
export function JoinPanel({ signedIn, member: initial }: { signedIn: boolean; member: boolean }) {
  const club = useClub(initial);
  const [confirmLeave, setConfirmLeave] = useState(false);

  if (club.member) {
    return (
      <div role="status" className="flex flex-col items-start gap-3 rounded-[20px] border border-line bg-surface p-6">
        <span className="grid size-11 place-items-center rounded-full bg-tint text-brand">
          <Check className="size-5" aria-hidden />
        </span>
        <h2 className="font-display text-2xl font-medium">You&apos;re in.</h2>
        <p className="text-[15px] text-muted">Welcome to {CLUB_NAME}. We&apos;ll message you when there&apos;s something worth knowing about.</p>
        <Button asChild size="lg" block className="mt-1">
          <Link href="/nagpur">See what&apos;s on</Link>
        </Button>
        {confirmLeave ? (
          <div className="flex w-full flex-wrap items-center gap-3 rounded-xl bg-field px-4 py-3 text-sm">
            <span className="flex-1">Leave and stop member messages?</span>
            <Button variant="danger" size="sm" loading={club.busy} onClick={club.leave}>
              Leave
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmLeave(false)}>
              Stay
            </Button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmLeave(true)} className="text-sm text-muted underline underline-offset-4 hover:text-ink">
            Leave membership
          </button>
        )}
        {club.error && <p className="text-sm text-danger">{club.error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {signedIn ? (
        <Button size="lg" block loading={club.busy} onClick={() => club.join("join_page")}>
          Join free
        </Button>
      ) : (
        <Button asChild size="lg" block>
          <Link href="/login?next=/join">Join free</Link>
        </Button>
      )}
      <p className="text-[13px] leading-relaxed text-muted">
        {CLUB_CONSENT}
        {!signedIn && " You'll sign in with your phone number first."}
      </p>
      {club.error && <p className="text-sm text-danger">{club.error}</p>}
    </div>
  );
}

/** One-tap card on the booking confirmation page, for people who aren't members yet. */
export function JoinClubCard({ bookingId, className }: { bookingId: string; className?: string }) {
  const club = useClub(false);
  return (
    <section aria-label={`Join ${CLUB_NAME}`} className={cn("relative overflow-hidden rounded-[20px] bg-feature p-5 text-white print:hidden", className)}>
      <span className="absolute -right-[30px] -top-10 size-[112px] rounded-full bg-feature-2" aria-hidden />
      <div className="relative flex flex-col gap-3">
        {club.member ? (
          <div role="status" className="flex items-center gap-3">
            <span className="grid size-9 flex-none place-items-center rounded-full bg-spark text-spark-ink">
              <Check className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-[17px] font-semibold">You&apos;re in.</p>
              <p className="text-[13px] text-feature-muted">Welcome to {CLUB_NAME}. Leave anytime from your profile.</p>
            </div>
          </div>
        ) : (
          <>
            <div>
              <p className="text-[18px] font-semibold">Join {CLUB_NAME}, free.</p>
              <p className="mt-0.5 text-[14px] text-feature-muted">{CLUB_PITCH}</p>
            </div>
            <Button variant="onDark" size="md" loading={club.busy} onClick={() => club.join("booking_done", bookingId)} className="self-start px-6">
              Join
            </Button>
            <p className="text-[12px] leading-snug text-feature-muted">
              Occasional messages on WhatsApp, SMS and your inbox. Leave anytime.{" "}
              <Link href="/join" className="underline underline-offset-2 hover:text-white">
                What you get
              </Link>
            </p>
            {club.error && <p className="text-sm text-spark">{club.error}</p>}
          </>
        )}
      </div>
    </section>
  );
}
