import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCityCookie } from "@/lib/session";
import { getCities, getCity } from "@/services/catalog";
import { CityGate } from "@/components/city/city-gate";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/utils";
import CityLayout from "./[city]/layout";
import { comingSoon } from "@/lib/site-mode";
import { ComingSoonLanding } from "@/components/coming-soon/landing";
import CityHome, { generateMetadata as cityHomeMetadata } from "./[city]/(home)/page";

/** The one live city, or null once there are several (then "/" asks which, or goes to the remembered one). */
async function onlyCity() {
  const cities = await getCities();
  return cities.length === 1 ? cities[0].slug : null;
}

export async function generateMetadata(): Promise<Metadata> {
  if (comingSoon()) {
    return {
      title: { absolute: `${SITE_NAME} | Coming soon to Nagpur` },
      description: "Find and book events, workshops, festivals and things to do in Nagpur. Launching soon.",
      alternates: { canonical: "/" },
    };
  }
  const only = await onlyCity();
  // Same page as /<city>, which stays the canonical address so the two don't compete in search.
  if (only) {
    const meta = await cityHomeMetadata({ params: Promise.resolve({ city: only }) });
    // The root layout's "| tonite" title template only reaches pages in folders below it, so add it here.
    return { ...meta, title: { absolute: `${String(meta.title)} | ${SITE_NAME}` } };
  }
  return { title: { absolute: `${SITE_NAME} | ${SITE_TAGLINE}` }, description: "Events, shows, activities and sports courts near you." };
}

export default async function Root() {
  if (comingSoon()) return <ComingSoonLanding />;
  const only = await onlyCity();
  if (only) {
    // One city live: its home is the site's front page, shown here with no redirect.
    const params = Promise.resolve({ city: only });
    return (
      <CityLayout params={params}>
        <CityHome params={params} />
      </CityLayout>
    );
  }
  const saved = await getCityCookie();
  if (saved && (await getCity(saved))) redirect(`/${saved}`);
  return <CityGate />;
}
