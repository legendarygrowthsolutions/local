import "server-only";
import type { City, User } from "@/contracts";
import { getCategories } from "@/services/catalog";
import { cityPageCounts, getHome } from "@/services/discover";

/** Everything the v2 home page shows, from the same data as the classic home. */
export async function getHomeV2Props(city: City, user: User | null) {
  const [home, { counts, entries }, allCats] = await Promise.all([getHome(city.slug, user), cityPageCounts(city), getCategories()]);
  const seen = new Set<string>();
  const pool = [...home.featured, ...home.quickFilters.flatMap((f) => f.items), ...home.rails.flatMap((r) => r.items)].filter((c) => !seen.has(c.id) && seen.add(c.id));

  // The carousel: what an admin featured, or the next things on that have a poster. The lineup fan below
  // shows other events, unless too few are left.
  const slides = (home.featured.length ? home.featured : pool.filter((c) => c.media[0])).slice(0, 6);
  const events = pool.filter((c) => c.kind === "event" && c.media[0]);
  const fresh = events.filter((c) => !slides.some((x) => x.id === c.id)).slice(0, 5);

  const tonight = (home.rails.find((r) => r.id === "today")?.items ?? []).filter((c) => c.kind === "event" && c.media[0]).slice(0, 5);

  // Tag rows: every subcategory and category with something on, each linking to a search for it.
  const tagSeen = new Set<string>();
  const tags = [...pool.map((c) => ({ label: c.subcategoryLabel ?? c.categoryLabel, icon: c.icon })), ...home.categories.map((c) => ({ label: c.name, icon: c.icon }))]
    .filter((t) => !tagSeen.has(t.label.toLowerCase()) && tagSeen.add(t.label.toLowerCase()))
    .map((t) => ({ ...t, label: t.label.toLowerCase(), href: `/${city.slug}/search?q=${encodeURIComponent(t.label)}` }));

  // Sports with something bookable here, busiest first, each with a photo from one of its venues.
  const sportsCat = allCats.find((c) => c.slug === "sports" && c.parentId === null);
  const sports = sportsCat
    ? allCats
        .filter((c) => c.parentId === sportsCat.id)
        .map((c) => ({
          id: c.id,
          name: c.name,
          icon: c.icon,
          href: `/${city.slug}/sports/${c.slug}`,
          count: counts.get(`/${city.slug}/sports/${c.slug}`) ?? 0,
          media: entries.find((e) => e.card.kind === "venue" && e.card.subcategoryLabel === c.name && e.card.media[0])?.card.media ?? [],
        }))
        .filter((s) => s.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 6)
    : [];

  return {
    city: { slug: city.slug, name: city.name },
    categories: home.categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name, icon: c.icon, count: counts.get(`/${city.slug}/${c.slug}`) ?? 0 })),
    quickFilters: home.quickFilters,
    rails: home.rails,
    carousel: { slides, featured: home.featured.length > 0 },
    // The fan is "Tonight's lineup" only when enough of today's events have posters; otherwise it says "Coming up".
    lineup: tonight.length >= 3 ? { tonight: true, posters: tonight } : { tonight: false, posters: fresh.length >= 3 ? fresh : events.slice(0, 5) },
    sports,
    total: counts.get(`/${city.slug}`) ?? pool.length,
    tags,
  };
}
