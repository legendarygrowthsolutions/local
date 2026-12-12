import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PlayGroup } from "@/components/play/play-group";
import { getSessionUser } from "@/lib/session";
import { abs } from "@/lib/seo";
import { getPlayGroup } from "@/services/play";

type Params = Promise<{ city: string; sport: string }>;
/** Deep links from venue pages: `?post=1&venue=<id>` opens "Post a game" there, `?join=<id>` opens that game's join sheet. */
type Search = Promise<{ post?: string; venue?: string; join?: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, sport } = await params;
  const g = await getPlayGroup(city, sport, null);
  if (!g) return {};
  const title = `${g.sport.name} players in ${g.city.name}: open games to join`;
  return {
    title,
    description: `Find ${g.sport.name.toLowerCase()} games that need players at ${g.venues.length} venues in ${g.city.name}, or post your own and split the court.`,
    alternates: { canonical: abs(`/${g.city.slug}/play/${g.sport.slug}`) },
  };
}

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { city, sport } = await params;
  const q = await searchParams;
  const user = await getSessionUser();
  const intent = q.join ? { joinId: q.join } : q.post ? { post: true, venueId: q.venue } : null;
  // Both need an account, so log in first and come straight back to the same sheet.
  if (intent && !user) {
    const next = `/${city}/play/${sport}?${new URLSearchParams(q.join ? { join: q.join } : { post: "1", ...(q.venue ? { venue: q.venue } : {}) })}`;
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }
  const g = await getPlayGroup(city, sport, user?.id ?? null);
  if (!g) notFound();
  return (
    <main className="mx-auto flex max-w-[960px] flex-col gap-4 pb-10 pt-4 md:px-8 md:pt-8">
      <nav aria-label="Breadcrumb" className="px-5 text-[13px] text-muted md:px-0">
        <Link href={`/${g.city.slug}/play`} className="hover:underline">
          Find players
        </Link>
        {" / "}
        <span className="text-ink">{g.sport.name}</span>
        <Link href={`/${g.city.slug}/sports/${g.sport.slug}`} className="float-right font-semibold text-brand hover:underline">
          Book a court
        </Link>
      </nav>
      <PlayGroup group={g} signedIn={!!user} intent={intent} />
    </main>
  );
}
