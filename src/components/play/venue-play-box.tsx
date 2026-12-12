import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { PlaySessionView } from "@/contracts";
import { formatINR } from "@/lib/pricing";
import { perPlayer } from "@/lib/sports/themes";
import { formatDay, formatRange, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";

interface Sport {
  slug: string;
  name: string;
  priceFrom: number;
}

/**
 * On a venue's page: the games here that still need players, each one tap from joining; or, when
 * there are none, an invitation to host one here. One job per state, so there is one main action.
 */
export function VenuePlayBox({ city, venueId, venueName, sports, games }: { city: string; venueId: string; venueName: string; sports: Sport[]; games: PlaySessionView[] }) {
  if (!sports.length) return null;
  const hostHref = (sport: string) => `/${city}/play/${sport}?post=1&venue=${venueId}`;
  const sportName = (slug: string) => sports.find((s) => s.slug === slug)?.name ?? slug;

  if (games.length) {
    const shown = games.slice(0, 3);
    return (
      <section className="flex flex-col gap-3 rounded-[24px] border border-line bg-surface p-4 md:p-5" aria-labelledby="venue-play">
        <div className="flex items-center gap-2">
          <span className="relative flex size-2.5" aria-hidden>
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-free opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-free" />
          </span>
          <h2 id="venue-play" className="font-display text-lg font-extrabold md:text-xl">
            {games.length === 1 ? "A game here needs players" : `${games.length} games here need players`}
          </h2>
        </div>
        <ul className="flex flex-col gap-2">
          {shown.map((g) => (
            <li key={g.id}>
              <Link href={`/${city}/play/${g.sport}?join=${g.id}`} className="group flex items-center gap-3 rounded-2xl bg-field px-3.5 py-3 transition-colors hover:bg-tint">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">
                    {formatDay(fromISO(g.startsAt).ymd)} · {formatRange(g.startsAt, g.endsAt)}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted">
                    {sports.length > 1 && <span>{sportName(g.sport)}</span>}
                    <span>
                      {g.players[0].name}
                      {g.joined > 0 && ` + ${g.joined}`} playing
                    </span>
                    <span className={cn("font-bold", g.spotsLeft === 1 ? "text-urgent" : "text-free")}>{g.spotsLeft === 1 ? "Last spot" : `${g.spotsLeft} spots left`}</span>
                  </span>
                </span>
                <span className="flex flex-none items-center gap-1.5 rounded-full bg-brand px-4 py-2.5 text-sm font-bold text-white group-hover:bg-brand-hover">
                  Join{g.split && ` · ${formatINR(g.split.ifFull)}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] text-muted">
          <span>No booking needed. You split the court with the group.</span>
          <Link href={hostHref(sports[0].slug)} className="font-semibold text-brand hover:underline">
            Times don&apos;t suit? Host your own
          </Link>
        </p>
      </section>
    );
  }

  const split = perPlayer(sports[0].slug, sports[0].priceFrom);
  return (
    <section className="relative overflow-hidden rounded-[24px] bg-feature p-5 text-white md:p-6" aria-labelledby="venue-play">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-spark">Short of players?</p>
      <h2 id="venue-play" className="mt-1.5 max-w-md font-display text-[22px] font-extrabold leading-tight md:text-[26px]">
        Host a game at {venueName}. We&apos;ll find you players.
      </h2>
      <p className="mt-2 max-w-md text-sm text-feature-muted">
        Post your time and how many you need. Players nearby join, and you split the court
        {split ? (
          <>
            : about <b className="text-white">{formatINR(split.each)} each</b> for {split.label}.
          </>
        ) : (
          "."
        )}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {sports.slice(0, 3).map((s, i) => (
          <Link
            key={s.slug}
            href={hostHref(s.slug)}
            className={cn(
              "inline-flex h-12 items-center gap-2 rounded-2xl px-5 text-[15px] font-bold transition-colors",
              i === 0 ? "bg-spark text-spark-ink hover:bg-[#f2c468]" : "border border-white/25 text-white hover:bg-white/10",
            )}
          >
            {sports.length > 1 ? `Host ${s.name.toLowerCase()}` : "Host a game"}
            {i === 0 && <ArrowRight className="size-4" aria-hidden />}
          </Link>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-feature-muted">Free to post · takes 20 seconds · cancel anytime</p>
    </section>
  );
}
