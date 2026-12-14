"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { blogSlugify, type BlogCategory } from "@/contracts";
import { api } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Row = BlogCategory & { posts: number };
const input = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand";

export function CategoryManager({ categories }: { categories: Row[] }) {
  const router = useRouter();
  const blank = { name: "", slug: "", description: "", sort: categories.length * 10 };
  const [editing, setEditing] = useState<Row | null>(null);
  const [d, setD] = useState(blank);
  const [slugTouched, setSlugTouched] = useState(false);
  const reset = () => {
    setEditing(null);
    setD({ ...blank, sort: (categories.length + 1) * 10 });
    setSlugTouched(false);
  };
  const save = useMutation({
    mutationFn: () =>
      api(editing ? `/api/admin/blog/categories/${editing.id}` : "/api/admin/blog/categories", {
        method: editing ? "PUT" : "POST",
        body: { name: d.name, slug: d.slug, description: d.description || null, sort: Number(d.sort) || 0 },
      }),
    onSuccess: () => {
      toast.success("Category saved");
      reset();
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/admin/blog/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Category removed");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="overflow-x-auto rounded-2xl border border-line bg-surface">
        {categories.length === 0 ? (
          <p className="p-6 text-sm text-muted">No categories yet. Posts can go without one, but categories give readers a way to browse.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                {["Category", "Posts", "Order", ""].map((h, i) => (
                  <th key={i} className="border-b border-line px-4 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c.id} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <span className="font-semibold">{c.name}</span>
                    <span className="block font-mono text-xs text-muted">/blog/category/{c.slug}</span>
                    {c.description && <span className="mt-1 block text-xs text-ink-2">{c.description}</span>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{c.posts}</td>
                  <td className="px-4 py-3 tabular-nums text-muted">{c.sort}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(c);
                        setD({ name: c.name, slug: c.slug, description: c.description ?? "", sort: c.sort });
                        setSlugTouched(true);
                      }}
                      className="inline-grid size-8 place-items-center rounded-lg text-muted hover:bg-field"
                      aria-label={`Edit ${c.name}`}
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => confirm(`Remove ${c.name}?`) && remove.mutate(c.id)}
                      className="inline-grid size-8 place-items-center rounded-lg text-muted hover:bg-danger-tint hover:text-danger"
                      aria-label={`Remove ${c.name}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <form
        className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 lg:self-start"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 className="text-lg font-semibold">{editing ? `Edit ${editing.name}` : "New category"}</h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Name</span>
          <input className={input} value={d.name} maxLength={60} onChange={(e) => setD({ ...d, name: e.target.value, ...(slugTouched ? {} : { slug: blogSlugify(e.target.value) }) })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">URL</span>
          <input
            className={cn(input, "font-mono text-sm")}
            value={d.slug}
            onChange={(e) => {
              setSlugTouched(true);
              setD({ ...d, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80) });
            }}
          />
          <span className="text-xs text-muted">/blog/category/{d.slug || "…"}</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Description</span>
          <textarea className="w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[15px] outline-none focus:border-brand" rows={2} maxLength={300} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
          <span className="text-xs text-muted">Shown at the top of the category page.</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Order</span>
          <input type="number" min={0} max={999} className={input} value={d.sort} onChange={(e) => setD({ ...d, sort: Number(e.target.value) })} />
        </label>
        <div className="flex gap-2">
          <Button type="submit" loading={save.isPending}>
            {editing ? "Save" : "Add category"}
          </Button>
          {editing && (
            <Button type="button" variant="ghost" onClick={reset}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
