import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { abs } from "@/lib/seo";
import { sportTheme } from "@/lib/sports/themes";
import { getCity } from "@/services/catalog";
import { listPlayGroups } from "@/services/play";

type Params = Promise<{ city: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const city = await getCity((await params).city);
  if (!city) return {};
  return {
    title: `Find players in ${city.name}: open games by sport`,
    description: `Open games that need players in ${city.name}. Pick your sport, join a game near you or post your own, and split the court.`,
    alternates: { canonical: abs(`/${city.slug}/play`) },
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every sport's group in this city: pick one to see its venues and open games. */
export default async function Page({ params }: { params: Params }) {
  const city = await getCity((await params).city);
  if (!city) notFound();
  const groups = await listPlayGroups(city);
  return (
    <main className="mx-auto flex max-w-[960px] flex-col gap-5 px-5 pb-10 pt-6 md:px-8 md:pt-10">
      <header>
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand">Open games · {city.name}</p>
        <h1 className="mt-1 font-display text-[28px] font-bold leading-tight md:text-4xl">Find players</h1>
        <p className="mt-1.5 text-[15px] text-muted">Pick your sport. Join a game that needs players, or post your own.</p>
      </header>
      {groups.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => {
            const theme = sportTheme(g.slug);
            return (
              <li key={g.slug}>
                <Link href={`/${city.slug}/play/${g.slug}`} className="flex items-center gap-3.5 rounded-[var(--radius-card)] border border-line bg-surface p-4 transition-colors hover:border-ink/30">
                  <span className="grid size-11 flex-none place-items-center rounded-full font-display text-lg font-bold" style={{ background: theme?.colors.bg ?? "var(--color-tint)", color: theme?.colors.ink ?? "var(--color-brand-ink)" }} aria-hidden>
                    {g.name[0]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-[17px] font-bold">{g.name}</span>
                    <span className="block truncate text-[13px] text-muted">{count(g.venues, "venue")}</span>
                  </span>
                  <span className={g.games ? "flex-none rounded-full bg-free-tint px-2.5 py-1 text-[12px] font-bold text-free" : "flex-none text-[13px] text-muted"}>{g.games ? count(g.games, "open game") : "Post the first"}</span>
                  <ChevronRight className="size-4 flex-none text-subtle" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-[var(--radius-card)] border border-dashed border-line-strong bg-surface px-6 py-10 text-center text-sm text-muted">No sports venues in {city.name} yet.</p>
      )}
    </main>
  );
}
