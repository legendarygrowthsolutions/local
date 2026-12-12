"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle, LocateFixed, MapPin, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { splitBill, type PlayGroupView, type PlaySessionView } from "@/contracts";
import { useMe } from "@/lib/api/hooks";
import { usePlayActions, usePlaySessions } from "@/lib/api/play-hooks";
import { formatINR } from "@/lib/pricing";
import { formatDay, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { EmptyState } from "@/components/ui/states";
import { GameCard } from "./game-card";
import { PostGameSheet } from "./post-game-sheet";
import { rankGames, rankVenues } from "@/lib/play-rank";
import { formatKm, useNearMe } from "./use-near-me";

/** The host by first name; "the host" when they never gave one. */
const hostName = (g: PlaySessionView) => (g.players[0].name === "Player" ? "the host" : g.players[0].name);
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** A city's group for one sport: open games (nearest first once we know where you are) and every venue. */
export function PlayGroup({ group, signedIn, intent }: { group: PlayGroupView; signedIn: boolean; intent?: { post?: boolean; venueId?: string; joinId?: string } | null }) {
  const { city, sport } = group;
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();
  const authed = me.data !== undefined ? !!me.data : signedIn;
  const near = useNearMe();
  const { data: games } = usePlaySessions(city.slug, sport.slug, group.sessions);
  const actions = usePlayActions(city.slug, sport.slug);

  const [tab, setTab] = useState<"games" | "venues">("games");
  // A deep link from a venue page opens the right sheet straight away.
  const [posting, setPostingState] = useState<{ venueId?: string } | null>(() => (intent?.post ? { venueId: group.venues.some((v) => v.id === intent.venueId) ? intent.venueId : undefined } : null));
  const [joining, setJoiningState] = useState<PlaySessionView | null>(() => (intent?.joinId && group.sessions.find((g) => g.id === intent.joinId && !g.role && g.spotsLeft > 0)) || null);
  // Once that sheet closes, drop the link's query so a refresh doesn't reopen it.
  const clearIntent = () => intent && router.replace(pathname, { scroll: false });
  const setPosting = (v: { venueId?: string } | null) => {
    setPostingState(v);
    if (!v) clearIntent();
  };
  const setJoining = (v: PlaySessionView | null) => {
    setJoiningState(v);
    if (!v) clearIntent();
  };

  const needLogin = () => {
    if (authed) return false;
    router.push(`/login?next=${encodeURIComponent(pathname)}`);
    return true;
  };

  // Nearest first once we know where the player is, otherwise soonest first. Their own games stay on top, in time order.
  const venues = rankVenues(group.venues, near.at);
  const ranked = rankGames(games, near.at).map(({ game, km }) => ({ g: game, km }));
  const mine = ranked.filter((x) => x.g.role).sort((a, b) => a.g.startsAt.localeCompare(b.g.startsAt));
  const open = ranked.filter((x) => !x.g.role);

  const card = ({ g, km }: { g: PlaySessionView; km: number | null }) => (
    <li key={g.id}>
      <GameCard
        game={g}
        km={km}
        sportName={sport.name}
        busy={(actions.leave.isPending && actions.leave.variables === g.id) || (actions.cancel.isPending && actions.cancel.variables === g.id)}
        onJoin={() => !needLogin() && setJoining(g)}
        onLeave={() => actions.leave.mutate(g.id, { onSuccess: () => toast.success("You've left the game"), onError: (e) => toast.error(message(e)) })}
        onCancel={() => actions.cancel.mutate(g.id, { onSuccess: () => toast.success("Game cancelled"), onError: (e) => toast.error(message(e)) })}
      />
    </li>
  );

  return (
    <div className="flex flex-col gap-5 px-5 md:px-0">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand">Open games · {city.name}</p>
          <h1 className="mt-1 font-display text-[28px] font-bold leading-tight md:text-4xl">{sport.name} players</h1>
          <p className="mt-1.5 text-[15px] text-muted">Join a game that needs players, or post your own. Split the court when you meet.</p>
        </div>
        <Button size="lg" className="md:px-7" onClick={() => !needLogin() && setPosting({})} disabled={!venues.length}>
          <Plus className="size-5" aria-hidden />
          Post a game
        </Button>
      </header>

      <div className="flex items-center justify-between gap-3">
        <div className="flex rounded-full bg-field p-1" role="tablist" aria-label="Show">
          {(
            [
              ["games", `Games${games.length ? ` (${games.length})` : ""}`],
              ["venues", `Venues (${venues.length})`],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn("h-9 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors", tab === id ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink")}
            >
              {text}
            </button>
          ))}
        </div>
        <NearChip state={near.state.status} onLocate={near.locate} />
      </div>

      {tab === "games" ? (
        games.length ? (
          <div className="flex flex-col gap-6">
            {mine.length > 0 && (
              <section className="flex flex-col gap-2.5" aria-labelledby="play-mine">
                <h2 id="play-mine" className="text-sm font-bold">
                  Your games
                </h2>
                <ul className="grid gap-3 md:grid-cols-2">{mine.map(card)}</ul>
              </section>
            )}
            {open.length > 0 && (
              <section className="flex flex-col gap-2.5" aria-labelledby="play-open">
                <h2 id="play-open" className="text-sm font-bold">
                  {near.at ? "Nearest to you" : "Coming up"}
                </h2>
                <ul className="grid gap-3 md:grid-cols-2">{open.map(card)}</ul>
              </section>
            )}
          </div>
        ) : (
          <EmptyState
            icon={<Users className="size-5" />}
            title="No open games yet"
            body={`Be the first: post a ${sport.name.toLowerCase()} game and players nearby can join.`}
            action={
              <Button onClick={() => !needLogin() && setPosting({})} disabled={!venues.length}>
                Post a game
              </Button>
            }
          />
        )
      ) : (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
          {venues.map((v) => (
            <li key={v.id} className="flex items-center gap-3 px-4 py-3">
              <Link href={v.href} className="group flex min-w-0 flex-1 items-center gap-3">
                <span className="grid size-10 flex-none place-items-center rounded-full bg-tint text-brand" aria-hidden>
                  <MapPin className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold group-hover:underline">{v.name}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {v.area}
                    {v.km != null && ` · ${formatKm(v.km)} away`}
                  </span>
                </span>
              </Link>
              <Button variant="soft" size="sm" className="flex-none" aria-label={`Post a game at ${v.name}`} onClick={() => !needLogin() && setPosting({ venueId: v.id })}>
                <Plus className="size-4" aria-hidden />
                <span className="hidden sm:inline">Post a game</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <PostGameSheet
        open={!!posting}
        onOpenChange={(o) => !o && setPosting(null)}
        sportName={sport.name}
        venues={venues}
        venueId={posting?.venueId}
        busy={actions.create.isPending}
        onSubmit={(input) =>
          actions.create.mutate(input, {
            onSuccess: () => {
              setPosting(null);
              setTab("games");
              toast.success("Your game is up. We'll show it to players nearby.");
            },
            onError: (e) => toast.error(message(e)),
          })
        }
      />

      <Sheet
        open={!!joining}
        onOpenChange={(o) => !o && setJoining(null)}
        title="Join this game?"
        description={joining ? `${joining.venue.name} · ${formatDay(fromISO(joining.startsAt).ymd)}, ${formatRange(joining.startsAt, joining.endsAt)}` : undefined}
        footer={
          <Button
            size="lg"
            block
            loading={actions.join.isPending}
            onClick={() =>
              joining &&
              actions.join.mutate(joining.id, {
                onSuccess: () => {
                  setJoining(null);
                  toast.success("You're in. Say hi to the host.");
                },
                onError: (e) => {
                  setJoining(null);
                  toast.error(message(e));
                },
              })
            }
          >
            Join and share my number
          </Button>
        }
      >
        {joining && (
          <div className="flex flex-col gap-3 pt-1">
            {joining.split && joining.totalCost != null && (
              <div className="flex items-baseline justify-between gap-3 rounded-2xl bg-field px-4 py-3.5">
                <div>
                  <p className="text-[15px] font-bold">Your share</p>
                  <p className="text-[13px] text-muted">
                    Court {joining.perHour != null && `${formatINR(joining.perHour)}/hr, `}{formatINR(joining.totalCost)} split between {joining.joined + 2} players. Pay {hostName(joining)} directly.
                  </p>
                </div>
                <b className="font-display text-2xl">{formatINR(splitBill(joining.totalCost, joining.joined + 2))}</b>
              </div>
            )}
            <p className="text-sm text-ink-2">
              Your name and mobile number will be shown to {hostName(joining)}
              {joining.joined > 0 && ` and the ${joining.joined} other ${joining.joined === 1 ? "player" : "players"}`} in this game, and you&apos;ll see theirs, so you can sort out the details. Nobody outside the game sees your number.
            </p>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function NearChip({ state, onLocate }: { state: "idle" | "locating" | "denied" | "unavailable" | "found"; onLocate: () => void }) {
  const base = "inline-flex h-9 flex-none items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold";
  if (state === "found")
    return (
      <span className={cn(base, "bg-tint text-brand-ink")}>
        <LocateFixed className="size-4" aria-hidden />
        Nearest first
      </span>
    );
  if (state === "denied" || state === "unavailable") return <span className={cn(base, "px-0 text-muted")}>Soonest first</span>;
  return (
    <button type="button" onClick={onLocate} disabled={state === "locating"} className={cn(base, "border border-line-strong bg-surface text-ink hover:border-ink/30")}>
      {state === "locating" ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <LocateFixed className="size-4" aria-hidden />}
      Near me
    </button>
  );
}
