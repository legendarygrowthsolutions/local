"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ExternalLink, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { blogSlugify, type BlogAuthor, type BlogAuthorInput } from "@/contracts";
import { api } from "@/lib/api/client";
import { fitImage } from "@/components/blog/fit-image";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Row = BlogAuthor & { avatar: string | null; posts: number };
type Draft = { slug: string; name: string; role: string; bio: string; avatar: string | null; website: string; instagram: string; x: string; linkedin: string };

const input = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand";
const area = "w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[15px] leading-relaxed outline-none focus:border-brand";
const empty: Draft = { slug: "", name: "", role: "", bio: "", avatar: null, website: "", instagram: "", x: "", linkedin: "" };

const fromRow = (a: Row): Draft => ({
  slug: a.slug,
  name: a.name,
  role: a.role ?? "",
  bio: a.bio,
  avatar: a.avatar,
  website: a.links.website ?? "",
  instagram: a.links.instagram ?? "",
  x: a.links.x ?? "",
  linkedin: a.links.linkedin ?? "",
});
const toInput = (d: Draft): BlogAuthorInput => ({
  slug: d.slug,
  name: d.name,
  role: d.role || null,
  bio: d.bio,
  avatar: d.avatar,
  links: { website: d.website.trim(), instagram: d.instagram.trim(), x: d.x.trim(), linkedin: d.linkedin.trim() },
});

function Field({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{title}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function AuthorForm({ author, onDone }: { author: Row | null; onDone: () => void }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(author ? fromRow(author) : empty);
  const [slugTouched, setSlugTouched] = useState(!!author);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => api(author ? `/api/admin/blog/authors/${author.id}` : "/api/admin/blog/authors", { method: author ? "PUT" : "POST", body: toInput(d) }),
    onSuccess: () => {
      toast.success("Author saved");
      onDone();
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <form
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 md:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 className="text-lg font-semibold">{author ? `Edit ${author.name}` : "New author"}</h2>
      <div className="flex items-center gap-4">
        {d.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.avatar} alt="" className="size-20 rounded-full border border-line object-cover" />
        ) : (
          <span className="grid size-20 place-items-center rounded-full border border-dashed border-line-strong text-muted">
            <UserRound className="size-7" />
          </span>
        )}
        <div className="flex gap-2">
          <label className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "cursor-pointer")}>
            {d.avatar ? "Replace photo" : "Add photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) set({ avatar: await fitImage(f, 480) });
              }}
            />
          </label>
          {d.avatar && (
            <Button size="sm" variant="ghost" onClick={() => set({ avatar: null })}>
              Remove
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field title="Name">
          <input className={input} value={d.name} maxLength={80} onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: blogSlugify(e.target.value) }) })} />
        </Field>
        <Field title="Role" hint="e.g. Founder, Food writer">
          <input className={input} value={d.role} maxLength={80} onChange={(e) => set({ role: e.target.value })} />
        </Field>
        <Field title="URL" hint={`/blog/author/${d.slug || "…"}`}>
          <input
            className={cn(input, "font-mono text-sm")}
            value={d.slug}
            onChange={(e) => {
              setSlugTouched(true);
              set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80) });
            }}
          />
        </Field>
      </div>
      <Field title="About the author" hint="Shown at the end of every post they write, and on their author page.">
        <textarea className={area} rows={4} maxLength={1500} value={d.bio} onChange={(e) => set({ bio: e.target.value })} />
      </Field>
      <div className="grid gap-3 md:grid-cols-2">
        {(
          [
            ["website", "Website"],
            ["instagram", "Instagram"],
            ["x", "X (Twitter)"],
            ["linkedin", "LinkedIn"],
          ] as const
        ).map(([k, label]) => (
          <Field key={k} title={label}>
            <input className={input} value={d[k]} placeholder="https://…" onChange={(e) => set({ [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>
          {author ? "Save author" : "Add author"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AuthorManager({ authors }: { authors: Row[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Row | "new" | null>(authors.length ? null : "new");
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/admin/blog/authors/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Author removed");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <AuthorForm key={editing === "new" ? "new" : editing.id} author={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      ) : (
        <div>
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" /> New author
          </Button>
        </div>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {authors.map((a) => (
          <li key={a.id} className="flex gap-3 rounded-2xl border border-line bg-surface p-4">
            {a.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.avatar} alt="" className="size-14 shrink-0 rounded-full border border-line object-cover" />
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-full bg-ink text-lg font-semibold text-surface">{a.name[0]}</span>
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-semibold">
                {a.name} {a.role && <span className="font-normal text-muted">· {a.role}</span>}
              </p>
              <p className="line-clamp-2 text-sm text-ink-2">{a.bio}</p>
              <p className="text-xs text-muted">
                {a.posts} {a.posts === 1 ? "post" : "posts"} ·{" "}
                <Link href={`/blog/author/${a.slug}`} target="_blank" className="inline-flex items-center gap-1 hover:text-ink">
                  /blog/author/{a.slug} <ExternalLink className="size-3" />
                </Link>
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-1">
              <button type="button" onClick={() => setEditing(a)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-field" aria-label={`Edit ${a.name}`}>
                <Pencil className="size-4" />
              </button>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => confirm(`Remove ${a.name}?`) && remove.mutate(a.id)}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-danger-tint hover:text-danger"
                aria-label={`Remove ${a.name}`}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
