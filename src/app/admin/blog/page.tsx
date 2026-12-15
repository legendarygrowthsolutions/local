import Link from "next/link";
import { ExternalLink, Newspaper, Plus, Star } from "lucide-react";
import { requireAdminPage } from "@/lib/guards";
import { listBlogPostsAdmin } from "@/services/blog";
import { AdminPage } from "@/components/admin/page-bits";
import { buttonVariants } from "@/components/ui/button";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";
import { BlogTabs } from "./tabs";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Blog" };

const STATE = { draft: ["Draft", "bg-field text-muted"], scheduled: ["Scheduled", "bg-warn-tint text-warn"], published: ["Published", "bg-free-tint text-free"] } as const;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");

export default async function BlogAdminPage() {
  await requireAdminPage();
  const posts = await listBlogPostsAdmin();
  return (
    <AdminPage
      title="Blog"
      sub="Write posts in MDX, schedule them, and see how far readers get."
      action={
        <Link href="/admin/blog/new" className={buttonVariants()}>
          <Plus className="size-4" /> New post
        </Link>
      }
      wide
    >
      <BlogTabs active="posts" counts={{ posts: posts.length }} />
      {posts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[20px] border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
          <Newspaper className="size-8 text-brand" />
          <p className="font-semibold">No posts yet</p>
          <p className="max-w-sm text-sm text-muted">Add an author, then write your first post. It stays a draft until you publish it.</p>
        </div>
      ) : (
        <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                {["Post", "Author", "Category", "Date", "Views", "Read 50%", "Finished", ""].map((h, i) => (
                  <th key={i} className="border-b border-line px-4 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const [label, cls] = STATE[p.state];
                return (
                  <tr key={p.id} className="border-b border-line align-top last:border-0">
                    <td className="max-w-[360px] px-4 py-3">
                      <span className="flex items-center gap-2">
                        {p.featured && <Star className="size-3.5 shrink-0 fill-current text-warn" aria-label="Featured" />}
                        <Link href={`/admin/blog/${urlId(p.id)}`} className="truncate font-semibold hover:underline">
                          {p.title}
                        </Link>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", cls)}>{label}</span>
                      </span>
                      <span className="mt-0.5 block truncate font-mono text-xs text-muted">/blog/{p.slug}</span>
                      {p.tags.length > 0 && <span className="mt-1 block truncate text-xs text-muted">{p.tags.map((t) => `#${t.name}`).join(" ")}</span>}
                    </td>
                    <td className="px-4 py-3">{p.authorName}</td>
                    <td className="px-4 py-3">{p.categoryName ?? <span className="text-muted">—</span>}</td>
                    <td className="px-4 py-3 text-xs text-muted">{formatDate(fromISO(p.publishedAt ?? p.updatedAt).ymd, true)}</td>
                    <td className="px-4 py-3 tabular-nums">{p.stats.views.toLocaleString("en-IN")}</td>
                    <td className="px-4 py-3 tabular-nums">{pct(p.stats.d50, p.stats.views)}</td>
                    <td className="px-4 py-3 tabular-nums">{pct(p.stats.d100, p.stats.views)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {p.publicHref && (
                        <Link href={p.publicHref} target="_blank" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "mr-1")}>
                          <ExternalLink className="size-4" /> View
                        </Link>
                      )}
                      <Link href={`/admin/blog/${urlId(p.id)}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                        Edit
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </AdminPage>
  );
}
