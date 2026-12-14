import { getCityCookie } from "@/lib/session";
import { repo } from "@/repositories";
import { getCategories } from "@/services/catalog";
import { SiteHeader } from "./site-header";
import { SiteFooter } from "./site-footer";
import { BottomTabs } from "./bottom-tabs";
import { FooterV2, HeaderV2 } from "@/components/v2/chrome";
import { getDesign } from "@/lib/design-server";
import { comingSoon } from "@/lib/site-mode";
import { ComingSoonShell } from "@/components/coming-soon/shell";

/** Header, footer and tabs for pages outside /{city}. City comes from cookie or profile. */
export async function AppChrome({ children, cityId }: { children: React.ReactNode; cityId?: string | null }) {
  // Before launch there are no cities to load: a plain header and a footer with the policies.
  if (comingSoon()) return <ComingSoonShell>{children}</ComingSoonShell>;
  const [slug, active, categories, design] = await Promise.all([getCityCookie(), repo.cities.list(), getCategories(), getDesign()]);
  const city = active.find((c) => c.slug === slug) ?? active.find((c) => c.id === cityId) ?? active[0];
  // While one city is live, the site's front page is that city's home (see src/app/page.tsx).
  const home = active.length > 1 ? `/${city.slug}` : "/";
  if (design === "v2") {
    const top = categories.filter((c) => c.parentId === null).map((c) => ({ id: c.id, slug: c.slug, name: c.name }));
    return (
      <>
        <HeaderV2 city={city.slug} cityName={city.name} home={home} pickCity={active.length > 1} categories={top} />
        <div className="min-h-dvh pb-28 md:pb-0">{children}</div>
        <FooterV2 city={city.slug} cityName={city.name} home={home} categories={top} />
        <BottomTabs city={city.slug} home={home} />
      </>
    );
  }
  return (
    <>
      <SiteHeader city={city.slug} cityName={city.name} home={home} pickCity={active.length > 1} />
      <div className="min-h-dvh pb-28 md:pb-0">{children}</div>
      <SiteFooter cities={active} categories={categories} current={city.slug} />
      <BottomTabs city={city.slug} home={home} />
    </>
  );
}
