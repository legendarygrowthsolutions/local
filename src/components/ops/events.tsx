"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ChevronRight, LoaderCircle } from "lucide-react";
import type { OpsEventSummary } from "@/contracts/festival";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { describeOpsError, opsFetch } from "@/lib/ops/api";
import { OpsLogout } from "./logout";
import { urlId } from "@/lib/url-id";

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "");

/** The events this person can work. With exactly one (and unless they asked for the list) it opens straight away. */
export function OpsEvents({ pick }: { pick: boolean }) {
  const router = useRouter();
  const events = useQuery({ queryKey: ["ops", "events"], queryFn: () => opsFetch<OpsEventSummary[]>("/api/ops/events"), staleTime: 0, refetchOnMount: "always" });
  const only = !pick && events.data?.length === 1 ? events.data[0] : null;
  useEffect(() => {
    if (only) router.replace(`/ops/${urlId(only.listingId)}`);
  }, [only, router]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 py-8">
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-end gap-2">
            <Wordmark className="text-brand" />
            <span className="text-base font-medium text-muted">staff</span>
          </p>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <OpsLogout />
          </div>
        </div>
        <h1 className="mt-4 font-display text-3xl font-medium">Your events</h1>
      </div>
      {events.isLoading || only ? (
        <p className="flex items-center gap-3 py-10 text-lg font-medium text-muted" role="status"><LoaderCircle className="size-6 animate-spin" /> {only ? `Opening ${only.title}…` : "Loading…"}</p>
      ) : events.error ? (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl bg-danger-tint p-4">
          <p className="text-base font-semibold text-danger">{describeOpsError(events.error)}</p>
          <Button size="lg" onClick={() => events.refetch()}>Try again</Button>
        </div>
      ) : events.data!.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-6 text-center">
          <p className="font-display text-xl font-medium">No events yet</p>
          <p className="mt-1 text-base text-muted">You&apos;re not on the staff list of any event. Ask the event manager to add the mobile number you signed in with.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {events.data!.map((e) => (
            <li key={e.listingId}>
              <Link href={`/ops/${urlId(e.listingId)}`} className="flex min-h-20 items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 active:bg-field">
                <span className="min-w-0">
                  <span className="block truncate text-xl font-semibold">{e.title}</span>
                  <span className="block truncate text-base text-muted">{[e.venueName, e.startsAt ? `${day(e.startsAt)} – ${day(e.endsAt)}` : ""].filter(Boolean).join(" · ")}</span>
                </span>
                <ChevronRight className="size-6 shrink-0 text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
