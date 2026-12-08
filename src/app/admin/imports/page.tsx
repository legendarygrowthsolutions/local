import { requireAdminPage } from "@/lib/guards";
import { repo } from "@/repositories";
import { listImportRuns } from "@/services/importers/runs";
import { AdminPage } from "@/components/admin/page-bits";
import { ImportsBoard } from "./imports-board";

export const metadata = { title: "Imports" };

export default async function ImportsPage() {
  await requireAdminPage();
  const [runs, cities] = await Promise.all([listImportRuns({ limit: 50 }), repo.cities.listAll()]);
  const names = new Map<string, string>();
  for (const id of new Set(runs.map((r) => r.startedBy).filter((x): x is string => !!x))) {
    const u = await repo.users.byId(id);
    if (u) names.set(id, u.name ?? `+91 ${u.phone}`);
  }
  return (
    <AdminPage
      title="Imports"
      sub="Fetch sports venues from KheloMore for a city, review what changed against our data, and apply the rows you pick. A fetch takes a few minutes and keeps running if you close this page."
      wide
    >
      <ImportsBoard
        cities={cities.filter((c) => c.active).map((c) => ({ id: c.id, name: c.name }))}
        cityNames={Object.fromEntries(cities.map((c) => [c.id, c.name]))}
        userNames={Object.fromEntries(names)}
        initialRuns={runs}
      />
    </AdminPage>
  );
}
