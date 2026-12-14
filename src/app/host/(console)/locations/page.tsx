import { requireHostPage } from "@/lib/host-session";
import { hostPlaces } from "@/services/places-admin";
import { PageHead } from "@/components/host/host-shell";
import { LocationsEditor } from "./locations-editor";

export const metadata = { title: "Locations" };

export default async function LocationsPage() {
  const ctx = await requireHostPage("/host/locations", { perm: "locations" });
  const rows = await hostPlaces(ctx);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <PageHead title="Locations" sub="Your places as people see them on tonite: name, hours, phone, website, photos, price range and what you serve. Changes go live straight away." />
      <LocationsEditor rows={rows} />
    </div>
  );
}
