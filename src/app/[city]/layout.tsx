import { notFound } from "next/navigation";
import { getCategories, getCities, getCity } from "@/services/catalog";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { BottomTabs } from "@/components/layout/bottom-tabs";
import { RememberCity } from "@/components/city/remember-city";

export default async function CityLayout({ children, params }: { children: React.ReactNode; params: Promise<{ city: string }> }) {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) notFound();
  const [cities, categories] = await Promise.all([getCities(), getCategories()]);
  // While one city is live, the site's front page is that city's home (src/app/page.tsx renders it at "/").
  const home = cities.length > 1 ? `/${city.slug}` : "/";
  return (
    <>
      <RememberCity slug={city.slug} />
      <SiteHeader city={city.slug} cityName={city.name} home={home} pickCity={cities.length > 1} />
      <div className="min-h-dvh pb-24 md:pb-0">{children}</div>
      <SiteFooter cities={cities} categories={categories} current={city.slug} />
      <BottomTabs city={city.slug} home={home} />
    </>
  );
}
