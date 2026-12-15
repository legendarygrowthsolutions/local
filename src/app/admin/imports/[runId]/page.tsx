import Link from "next/link";
import { requireAdminPage } from "@/lib/guards";
import { or404 } from "@/lib/or404";
import { repo } from "@/repositories";
import { getImportRun } from "@/services/importers/runs";
import { reviewImportRun } from "@/services/importers/khelomore/sync";
import { AdminPage } from "@/components/admin/page-bits";
import { RunProgress } from "./run-progress";
import { RunReview } from "./run-review";
import { realId } from "@/lib/url-id-server";

export const metadata = { title: "Import review" };

export default async function ImportRunPage({ params }: { params: Promise<{ runId: string }> }) {
  await requireAdminPage();
  const runId = await realId((await params).runId, ["importRuns"]);
  const run = await or404(getImportRun(runId));
  const city = await repo.cities.byId(run.cityId);
  const back = (
    <Link href="/admin/imports" className="text-sm font-semibold text-brand hover:underline">
      ← All imports
    </Link>
  );
  if (run.status !== "done") {
    return (
      <AdminPage title={`KheloMore · ${city?.name ?? run.cityId}`} sub="This fetch hasn't finished. The review appears here when it has." action={back}>
        <RunProgress initial={run} />
      </AdminPage>
    );
  }
  const review = await reviewImportRun(runId);
  return (
    <AdminPage
      title={`KheloMore · ${review.city.name}`}
      sub={`Fetched ${new Date(review.crawledAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · prices from ${review.sampleDates.weekday} (weekday) and ${review.sampleDates.weekend} (weekend). Compared with what's in the database now.`}
      action={back}
      wide
    >
      <RunReview review={review} />
    </AdminPage>
  );
}
