import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { or404 } from "@/lib/or404";
import { repo } from "@/repositories";
import { getGuideEditor, guidePath } from "@/services/guides";
import { AdminPage } from "@/components/admin/page-bits";
import { GuideEditor } from "../guide-editor";
import { editorOptions } from "../options";
import { realId } from "@/lib/url-id-server";

export const metadata = { title: "Edit guide" };

export default async function EditGuidePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const id = await realId((await params).id, ["guides"]);
  const [{ guide, targets }, opts] = await Promise.all([or404(getGuideEditor(id)), editorOptions(repo)]);
  const city = opts.cities.find((c) => c.id === guide.cityId);
  return (
    <AdminPage
      title={guide.title}
      sub={`${city?.name ?? "Unknown city"} · ${guide.items.length} ${guide.items.length === 1 ? "item" : "items"}`}
      action={
        <Link href="/admin/guides" className="flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
          <ChevronLeft className="size-4" /> All guides
        </Link>
      }
      wide
    >
      <GuideEditor key={guide.updatedAt + guide.status} guide={guide} targets={targets} publicHref={city && guide.status === "published" ? guidePath(city.slug, guide.slug) : null} {...opts} />
    </AdminPage>
  );
}
