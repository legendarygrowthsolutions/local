import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { getCities } from "@/services/catalog";
import { StartForm } from "./start-form";

export const metadata: Metadata = { title: "Host your own events", robots: { index: false } };

export default async function OrganiserStart() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/organiser/start");
  const cities = (await getCities()).filter((c) => c.active);
  const nagpur = cities.find((c) => c.slug === "nagpur") ?? cities[0];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-10">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">For organisers</p>
        <h1 className="mt-2 font-display text-4xl font-bold leading-[1.05]">
          Run your event<span className="text-brand">.</span>
        </h1>
        <p className="mt-3 text-muted">Private invites for parties, meetups and anything else. No public listing needed.</p>
      </div>
      <StartForm cities={cities.map((c) => ({ id: c.id, name: c.name }))} defaultCityId={nagpur?.id ?? ""} />
    </main>
  );
}
