import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCity } from "@/services/catalog";
import { getSessionUser } from "@/lib/session";
import { JsonLd, organization, abs } from "@/lib/seo";
import { SITE_NAME } from "@/lib/utils";
import { HomeV2 } from "@/components/v2/home-v2";
import { getHomeV2Props } from "@/components/v2/home-data";

export async function generateMetadata({ params }: { params: Promise<{ city: string }> }): Promise<Metadata> {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) return {};
  return {
    title: `Things to do in ${city.name}: events, workshops & sports`,
    description: `Discover the best events, workshops, meetups, exhibitions and sports courts in ${city.name}. Book tickets and slots in seconds on ${SITE_NAME}`,
    alternates: { canonical: abs(`/${city.slug}`) },
    openGraph: { title: `Things to do in ${city.name}`, url: abs(`/${city.slug}`) },
  };
}

export default async function CityHome({ params }: { params: Promise<{ city: string }> }) {
  const { city: slug } = await params;
  const city = await getCity(slug);
  if (!city) notFound();
  const user = await getSessionUser();
  return (
    <>
      <JsonLd data={organization()} />
      <HomeV2 {...await getHomeV2Props(city, user)} />
    </>
  );
}
