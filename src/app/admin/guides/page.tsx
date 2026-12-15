import Link from "next/link";
import { BookOpenText, ExternalLink, Plus } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { listGuidesAdmin, MIN_GUIDE_ITEMS } from "@/services/guides";
import { AdminPage } from "@/components/admin/page-bits";
import { buttonVariants } from "@/components/ui/button";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "City guides" };

export default async function GuidesAdminPage() {
  await requireAdminPage();
  const guides = await listGuidesAdmin();
  return (
    <AdminPage
      title="City guides"
      sub="Editorial pages like “Top things to do in Nagpur”: your intro and FAQ around live listings, venues and places."
      action={
        <Link href="/admin/guides/new" className={buttonVariants()}>
          <Plus className="size-4" /> New guide
        </Link>
      }
      wide
    >
      {guides.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <BookOpenText className="size-8 text-brand" />
          <p className="font-semibold">No guides yet</p>
          <p className="max-w-sm text-sm text-muted">Write a guide for a city: pick listings and venues that are on sale, add places that aren&apos;t, and say why each one is on the list.</p>
        </div>
      ) : (
        <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                {["Guide", "City", "Items", "Updated", ""].map((h, i) => (
                  <th key={i} className="border-b border-line px-4 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {guides.map((g) => (
                <tr key={g.id} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      <Link href={`/admin/guides/${urlId(g.id)}`} className="font-semibold hover:underline">
                        {g.title}
                      </Link>
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", g.status === "published" ? "bg-free-tint text-free" : "bg-field text-muted")}>
                        {g.status === "published" ? "Published" : "Draft"}
                      </span>
                    </span>
                    <span className="mt-0.5 block font-mono text-xs text-muted">/{g.slug}</span>
                  </td>
                  <td className="px-4 py-3">{g.cityName}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {g.items}
                    {g.items < MIN_GUIDE_ITEMS && <span className="block text-xs text-warn">Under {MIN_GUIDE_ITEMS}: not indexed</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{formatDate(fromISO(g.updatedAt).ymd, true)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {g.publicHref && (
                      <Link href={g.publicHref} target="_blank" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mr-1")}>
                        <ExternalLink className="size-4" /> View
                      </Link>
                    )}
                    <Link href={`/admin/guides/${urlId(g.id)}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </AdminPage>
  );
}
