import { notFound } from "next/navigation";
import { getCategories, getCities, getCity } from "@/services/catalog";
import { BottomTabs } from "@/components/layout/bottom-tabs";
import { RememberCity } from "@/components/city/remember-city";
import { FooterV2, HeaderV2 } from "@/components/v2/chrome";

export default async function CityLayout({ children, params }: { children: React.ReactNode; params: Promise<{ city: string }> }) {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) notFound();
  const [cities, categories] = await Promise.all([getCities(), getCategories()]);
  // While one city is live, the site's front page is that city's home (src/app/page.tsx renders it at "/").
  const home = cities.length > 1 ? `/${city.slug}` : "/";
  const top = categories.filter((c) => c.parentId === null).map((c) => ({ id: c.id, slug: c.slug, name: c.name }));
  return (
    <>
      <RememberCity slug={city.slug} />
      <HeaderV2 city={city.slug} cityName={city.name} home={home} pickCity={cities.length > 1} categories={top} />
      <div className="min-h-dvh pb-24 md:pb-0">{children}</div>
      <FooterV2 city={city.slug} cityName={city.name} home={home} categories={top} />
      <BottomTabs city={city.slug} home={home} />
    </>
  );
}
