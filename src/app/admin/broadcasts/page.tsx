import { requireAdminPage } from "@/lib/guards";
import { repo } from "@/repositories";
import { listBroadcasts } from "@/services/broadcasts";
import { getCategoryTree } from "@/services/catalog";
import { AdminPage } from "@/components/admin/page-bits";
import { BroadcastComposer } from "@/components/admin/broadcast-composer";

export const metadata = { title: "Broadcasts" };

export default async function BroadcastsPage() {
  const admin = await requireAdminPage();
  const [history, cities, tree] = await Promise.all([listBroadcasts(admin), repo.cities.listAll(), getCategoryTree()]);
  // Interests are subcategory slugs (see the profile form).
  const categories = tree.flatMap((c) => c.children.map((s) => ({ slug: s.slug, name: `${s.name} · ${c.name}` })));
  return (
    <AdminPage title="Broadcasts" sub="Send a message to people's in-app inbox: everyone, people who booked an event, followers of a host and more." wide>
      <BroadcastComposer
        history={history}
        cities={cities.map((c) => ({ id: c.id, name: c.name }))}
        categories={categories}
      />
    </AdminPage>
  );
}
