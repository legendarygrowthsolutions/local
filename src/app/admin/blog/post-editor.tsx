"use client";

import { Select } from "@/components/ui/select";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bold, Code2, Columns2, ExternalLink, Eye, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered, Loader2, MessageSquareQuote, PenLine, Star, Trash2, X } from "lucide-react";
import { BLOG_BODY_MAX, BLOG_MAX_TAGS, blogSlugify, type BlogPost, type BlogPostInput, type BlogPostStats } from "@/contracts";
import { api } from "@/lib/api/client";
import { fitImage } from "@/components/blog/fit-image";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { previewBlogAction, type BlogPreview } from "./preview-action";
import { urlId } from "@/lib/url-id";

type Opt = { id: string; name: string };
type State = "draft" | "scheduled" | "published";

type Draft = {
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  cover: string | null;
  coverAlt: string;
  authorId: string;
  categoryId: string;
  tags: string[];
  featured: boolean;
  seoTitle: string;
  seoDescription: string;
  /** `datetime-local` value in the browser's time zone, or "" for "when published". */
  publishAt: string;
};

const input = "h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-[15px] outline-none focus:border-brand disabled:bg-field disabled:text-muted";
const area = "w-full rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-[15px] leading-relaxed outline-none focus:border-brand";
const card = "flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 md:p-5";

const STARTER = `Open with a line or two that tells readers why this matters tonight.

## The first section

Write in plain **markdown**: headings, lists, [links](https://example.com) and images.

<Callout type="tip" title="Good to know">
Use callouts for tips, notes and warnings.
</Callout>

## The second section

- A list item
- Another one
`;

const pad = (n: number) => String(n).padStart(2, "0");
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromPost(p: BlogPost | null, authors: Opt[]): Draft {
  if (!p)
    return { slug: "", title: "", excerpt: "", body: STARTER, cover: null, coverAlt: "", authorId: authors[0]?.id ?? "", categoryId: "", tags: [], featured: false, seoTitle: "", seoDescription: "", publishAt: "" };
  return {
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt,
    body: p.body,
    cover: p.coverMediaId ? `/media/${p.coverMediaId}` : null,
    coverAlt: p.coverAlt ?? "",
    authorId: p.authorId,
    categoryId: p.categoryId ?? "",
    tags: p.tags.map((t) => t.name),
    featured: p.featured,
    seoTitle: p.seoTitle ?? "",
    seoDescription: p.seoDescription ?? "",
    publishAt: toLocalInput(p.publishedAt),
  };
}

function toInput(d: Draft): BlogPostInput {
  return {
    slug: d.slug,
    title: d.title,
    excerpt: d.excerpt,
    body: d.body,
    cover: d.cover,
    coverAlt: d.coverAlt || null,
    authorId: d.authorId,
    categoryId: d.categoryId || null,
    tags: d.tags,
    featured: d.featured,
    seoTitle: d.seoTitle || null,
    seoDescription: d.seoDescription || null,
    publishedAt: d.publishAt ? new Date(d.publishAt).toISOString() : null,
  };
}

function Label({ title, hint, children, className, count }: { title: string; hint?: React.ReactNode; children: React.ReactNode; className?: string; count?: [number, number] }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="flex items-baseline justify-between gap-2 text-sm font-semibold">
        {title}
        {count && <span className={cn("text-xs font-normal tabular-nums", count[0] > count[1] ? "text-danger" : "text-muted")}>{`${count[0]}/${count[1]}`}</span>}
      </span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function TagInput({ tags, onChange, known }: { tags: string[]; onChange: (t: string[]) => void; known: string[] }) {
  const [v, setV] = useState("");
  const add = (raw: string) => {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...tags];
    for (const t of parts) if (next.length < BLOG_MAX_TAGS && blogSlugify(t) && !next.some((x) => blogSlugify(x) === blogSlugify(t))) next.push(t.slice(0, 40));
    onChange(next);
    setV("");
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-2 py-1.5 focus-within:border-brand">
        {tags.map((t) => (
          <span key={t} className="inline-flex h-7 items-center gap-1 rounded-full bg-field pl-2.5 pr-1 text-[13px] font-semibold">
            #{t}
            <button type="button" onClick={() => onChange(tags.filter((x) => x !== t))} className="grid size-5 place-items-center rounded-full hover:bg-line" aria-label={`Remove ${t}`}>
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          list="blog-known-tags"
          className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 text-[15px] outline-none"
          value={v}
          disabled={tags.length >= BLOG_MAX_TAGS}
          placeholder={tags.length >= BLOG_MAX_TAGS ? "Tag limit reached" : tags.length ? "Add another…" : "Type a tag and press Enter"}
          onChange={(e) => (e.target.value.endsWith(",") ? add(e.target.value) : setV(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(v);
            } else if (e.key === "Backspace" && !v && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={() => v.trim() && add(v)}
          aria-label="Add a tag"
        />
      </div>
      <datalist id="blog-known-tags">
        {known.filter((k) => !tags.includes(k)).map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
    </div>
  );
}

function CoverPick({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="aspect-[2/1] w-full rounded-xl border border-line object-cover" />
      ) : (
        <span className="grid aspect-[2/1] w-full place-items-center rounded-xl border border-dashed border-line-strong text-muted">
          <span className="flex flex-col items-center gap-1 text-xs">
            <ImagePlus className="size-6" /> 2:1, at least 1600px wide
          </span>
        </span>
      )}
      <div className="flex gap-2">
        <label className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "cursor-pointer")}>
          {value ? "Replace" : "Upload hero image"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) onChange(await fitImage(f, 1600));
            }}
          />
        </label>
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

const COMPONENT_HELP = [
  { name: "Callout", code: '<Callout type="tip" title="Book early">\nText here.\n</Callout>', note: "type: note, tip or warning" },
  { name: "Figure", code: '<Figure src="/media/…" alt="What it shows" caption="Optional caption" />', note: "Use the image button to upload" },
  { name: "YouTube", code: '<YouTube id="VIDEO_ID" title="What it is" />', note: "The id from the video's URL" },
  { name: "CTA", code: '<CTA href="/nagpur" label="See what’s on" />', note: "A button-style link" },
];

const TOOLS = [
  { id: "h2", icon: Heading2, label: "Heading" },
  { id: "h3", icon: Heading3, label: "Subheading" },
  { id: "bold", icon: Bold, label: "Bold" },
  { id: "italic", icon: Italic, label: "Italic" },
  { id: "link", icon: Link2, label: "Link" },
  { id: "ul", icon: List, label: "Bulleted list" },
  { id: "ol", icon: ListOrdered, label: "Numbered list" },
  { id: "quote", icon: MessageSquareQuote, label: "Quote" },
  { id: "callout", icon: Code2, label: "Callout" },
] as const;

/** Markdown body editor with a formatting toolbar and a server-rendered live preview. */
function BodyEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"write" | "split" | "preview">("split");
  const [preview, setPreview] = useState<BlogPreview | null>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    if (mode === "write") return;
    const t = setTimeout(() => start(async () => setPreview(await previewBlogAction(value))), 500);
    return () => clearTimeout(t);
  }, [value, mode]);

  /** Wrap the selection (or insert a placeholder) and keep the cursor sensible. */
  const wrap = (before: string, after = "", placeholder = "") => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const sel = value.slice(s, e) || placeholder;
    const next = value.slice(0, s) + before + sel + after + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, s + before.length + sel.length);
    });
  };
  const line = (prefix: string, placeholder: string) => {
    const el = ref.current;
    if (!el) return;
    const s = el.selectionStart;
    const start = value.lastIndexOf("\n", s - 1) + 1;
    const lead = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    const hasText = el.selectionEnd > s;
    if (hasText) return wrap(prefix);
    const atLineStart = s === start;
    const ins = (atLineStart ? "" : "\n\n") + lead + prefix + placeholder;
    onChange(value.slice(0, s) + ins + value.slice(s));
    requestAnimationFrame(() => {
      el.focus();
      const p = s + ins.length;
      el.setSelectionRange(p - placeholder.length, p);
    });
  };
  const block = (text: string) => {
    const el = ref.current;
    const s = el?.selectionEnd ?? value.length;
    const ins = `${s > 0 && value[s - 1] !== "\n" ? "\n\n" : ""}${text}\n`;
    onChange(value.slice(0, s) + ins + value.slice(s));
    requestAnimationFrame(() => el?.focus());
  };

  const run = (tool: (typeof TOOLS)[number]["id"]) => {
    if (tool === "h2") line("## ", "Section heading");
    else if (tool === "h3") line("### ", "Subheading");
    else if (tool === "bold") wrap("**", "**", "bold text");
    else if (tool === "italic") wrap("_", "_", "italic text");
    else if (tool === "link") wrap("[", "](https://)", "link text");
    else if (tool === "ul") line("- ", "List item");
    else if (tool === "ol") line("1. ", "List item");
    else if (tool === "quote") line("> ", "A line worth quoting");
    else block('<Callout type="tip" title="Good to know">\nYour tip here.\n</Callout>');
  };

  const uploadImage = async (f: File) => {
    setUploading(true);
    try {
      const { url } = await api<{ url: string }>("/api/admin/blog/images", { body: { image: await fitImage(f, 1600) } });
      block(`<Figure src="${url}" alt="Describe the photo" caption="" />`);
      toast.success("Image added");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const over = value.length > BLOG_BODY_MAX;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-0.5 rounded-xl border border-line bg-field p-1">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" title={t.label} aria-label={t.label} disabled={mode === "preview"} onClick={() => run(t.id)} className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-surface disabled:opacity-40">
              <t.icon className="size-4" />
            </button>
          ))}
          <label title="Upload an image" className={cn("grid size-8 cursor-pointer place-items-center rounded-lg text-ink-2 hover:bg-surface", mode === "preview" && "pointer-events-none opacity-40")}>
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="sr-only"
              aria-label="Upload an image"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) uploadImage(f);
              }}
            />
          </label>
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-field p-1" role="tablist" aria-label="Editor view">
          {(
            [
              ["write", PenLine, "Write"],
              ["split", Columns2, "Split"],
              ["preview", Eye, "Preview"],
            ] as const
          ).map(([m, Icon, label]) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold", mode === m ? "bg-surface text-ink shadow-soft" : "text-muted hover:text-ink", m === "split" && "max-lg:hidden")}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className={cn("grid gap-3", mode === "split" && "lg:grid-cols-2")}>
        {mode !== "preview" && (
          <textarea
            ref={ref}
            className={cn(area, "min-h-[520px] font-mono text-[13.5px] leading-[1.7]", mode === "split" && "lg:h-[70vh]")}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            spellCheck
            aria-label="Post body (MDX)"
          />
        )}
        {mode !== "write" && (
          <div className={cn("relative min-h-[520px] overflow-y-auto rounded-xl border border-line bg-ground p-5", mode === "split" && "lg:h-[70vh]")} aria-live="polite">
            {pending && <Loader2 className="absolute right-3 top-3 size-4 animate-spin text-muted" />}
            {preview?.ok === false && (
              <div className="mb-4 rounded-xl border border-danger-line bg-danger-tint p-3 text-sm text-danger">
                <p className="font-semibold">This won&apos;t publish yet</p>
                <p className="mt-1 font-mono text-[13px]">{preview.error}</p>
              </div>
            )}
            {preview?.ok && (
              <>
                <p className="mb-4 text-xs text-muted">
                  {preview.minutes} min read{preview.toc.length > 0 ? ` · ${preview.toc.length} sections` : ""}
                </p>
                {preview.node}
              </>
            )}
            {!preview && <p className="text-sm text-muted">Rendering…</p>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 text-xs text-muted">
        <span>
          Markdown with the blog&apos;s components. No code: <code>{"{…}"}</code>, <code>import</code> and other HTML tags are refused.
          <button type="button" className="ml-1 font-semibold text-brand hover:underline" onClick={() => setHelp((h) => !h)}>
            {help ? "Hide components" : "Show components"}
          </button>
        </span>
        <span className={cn("tabular-nums", over && "font-semibold text-danger")}>
          {value.length.toLocaleString("en-IN")}/{BLOG_BODY_MAX.toLocaleString("en-IN")}
        </span>
      </div>
      {help && (
        <div className="grid gap-2 md:grid-cols-2">
          {COMPONENT_HELP.map((c) => (
            <button key={c.name} type="button" onClick={() => block(c.code)} className="flex flex-col gap-1 rounded-xl border border-line bg-field p-3 text-left hover:border-line-strong" title="Insert at the cursor">
              <span className="text-sm font-semibold">
                {c.name} <span className="font-normal text-muted">· {c.note}</span>
              </span>
              <code className="whitespace-pre-wrap font-mono text-xs text-ink-2">{c.code}</code>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StatsCard({ stats }: { stats: BlogPostStats }) {
  const pct = (n: number) => (stats.views ? `${Math.round((n / stats.views) * 100)}%` : "—");
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold">Readers</h2>
      <p className="font-display text-[28px] leading-none">
        {stats.views.toLocaleString("en-IN")} <span className="font-sans text-sm text-muted">views</span>
      </p>
      <div className="flex flex-col gap-1.5">
        {([25, 50, 75, 100] as const).map((d) => {
          const n = stats[`d${d}`];
          return (
            <div key={d} className="flex items-center gap-2 text-xs">
              <span className="w-10 tabular-nums text-muted">{d}%</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-field">
                <span className="block h-full rounded-full bg-brand" style={{ width: stats.views ? `${Math.min(100, (n / stats.views) * 100)}%` : 0 }} />
              </span>
              <span className="w-10 text-right tabular-nums">{pct(n)}</span>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">Share of readers who scrolled past each point of the article.</p>
    </section>
  );
}

export function PostEditor({
  post,
  state,
  stats,
  authors,
  categories,
  knownTags,
  publicHref,
}: {
  post: BlogPost | null;
  state: State | null;
  stats: BlogPostStats | null;
  authors: Opt[];
  categories: Opt[];
  knownTags: string[];
  publicHref: string | null;
}) {
  const router = useRouter();
  const initial = useMemo(() => fromPost(post, authors), [post, authors]);
  const [d, setD] = useState<Draft>(initial);
  const [slugTouched, setSlugTouched] = useState(!!post);
  // "Now" as of opening the editor: good enough to tell a scheduled date from a past one.
  const [openedAt] = useState(() => Date.now());
  const [seoOpen, setSeoOpen] = useState(!!(post?.seoTitle || post?.seoDescription));
  const dirty = JSON.stringify(toInput(d)) !== JSON.stringify(toInput(initial));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: () => api<{ post: BlogPost }>(post ? `/api/admin/blog/posts/${post.id}` : "/api/admin/blog/posts", { method: post ? "PUT" : "POST", body: toInput(d) }),
    onSuccess: ({ post: p }) => {
      toast.success("Post saved");
      if (!post) router.replace(`/admin/blog/${urlId(p.id)}`);
      else router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const status = useMutation({
    mutationFn: (s: "draft" | "published") => api<{ post: BlogPost }>(`/api/admin/blog/posts/${post!.id}/status`, { body: { status: s } }),
    onSuccess: ({ post: p }) => {
      const future = p.publishedAt && Date.parse(p.publishedAt) > Date.now();
      toast.success(p.status === "published" ? (future ? "Post scheduled" : "Post published") : "Post moved back to drafts");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/admin/blog/posts/${post!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Post deleted");
      router.replace("/admin/blog");
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const live = post?.status === "published";
  const badge = { draft: ["Draft", "bg-field text-muted"], scheduled: ["Scheduled", "bg-warn-tint text-warn"], published: ["Published", "bg-free-tint text-free"] } as const;
  const [badgeText, badgeCls] = state ? badge[state] : (["New", "bg-field text-muted"] as const);
  const futureDate = d.publishAt && new Date(d.publishAt).getTime() > openedAt;

  if (!authors.length) {
    return (
      <div className={cn(card, "items-start")}>
        <p className="font-semibold">Add an author first</p>
        <p className="text-sm text-muted">Every post shows who wrote it, with an “About the author” box.</p>
        <Link href="/admin/blog/authors" className={buttonVariants()}>
          Add an author
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-5">
        <section className={card}>
          <Label title="Title" count={[d.title.length, 140]}>
            <input
              className={cn(input, "h-12 font-display text-[20px]")}
              value={d.title}
              maxLength={160}
              onChange={(e) => set({ title: e.target.value, ...(slugTouched ? {} : { slug: blogSlugify(e.target.value) }) })}
              placeholder="e.g. Ten things to do in Nagpur this winter"
            />
          </Label>
          <Label title="URL" hint={`/blog/${d.slug || "…"}`}>
            <input
              className={cn(input, "font-mono text-sm")}
              value={d.slug}
              onChange={(e) => {
                setSlugTouched(true);
                set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80) });
              }}
            />
          </Label>
          <Label title="Summary" hint="Shown on cards, under the title, and in search results." count={[d.excerpt.length, 400]}>
            <textarea className={area} rows={2} value={d.excerpt} onChange={(e) => set({ excerpt: e.target.value })} />
          </Label>
        </section>

        <section className={card}>
          <h2 className="text-lg font-semibold">Post</h2>
          <BodyEditor value={d.body} onChange={(body) => set({ body })} />
        </section>

        <section className={card}>
          <button type="button" className="flex items-center justify-between text-left" onClick={() => setSeoOpen((o) => !o)} aria-expanded={seoOpen}>
            <span>
              <span className="block text-lg font-semibold">Search & sharing</span>
              <span className="block text-xs text-muted">Optional. Defaults to the title and summary.</span>
            </span>
            <span className="text-sm font-semibold text-brand">{seoOpen ? "Hide" : "Edit"}</span>
          </button>
          {seoOpen && (
            <>
              <Label title="SEO title" count={[d.seoTitle.length, 70]}>
                <input className={input} value={d.seoTitle} maxLength={90} placeholder={d.title} onChange={(e) => set({ seoTitle: e.target.value })} />
              </Label>
              <Label title="Meta description" count={[d.seoDescription.length, 170]}>
                <textarea className={area} rows={2} value={d.seoDescription} placeholder={d.excerpt} onChange={(e) => set({ seoDescription: e.target.value })} />
              </Label>
              <div className="rounded-xl border border-line p-3">
                <p className="truncate text-[13px] text-muted">/blog/{d.slug || "…"}</p>
                <p className="truncate text-[17px] text-brand-ink">{d.seoTitle || d.title || "Post title"}</p>
                <p className="line-clamp-2 text-sm text-ink-2">{d.seoDescription || d.excerpt || "Summary"}</p>
              </div>
            </>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-6 xl:self-start">
        <section className={card}>
          <p className="flex items-center gap-2 text-sm">
            Status:
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", badgeCls)}>{badgeText}</span>
          </p>
          <Label title="Publish date" hint={futureDate ? "In the future: the post goes live then." : "Empty = the moment you publish."}>
            <input type="datetime-local" className={input} value={d.publishAt} onChange={(e) => set({ publishAt: e.target.value })} />
          </Label>
          <Button block loading={save.isPending} disabled={!dirty && !!post} onClick={() => save.mutate()}>
            {post ? "Save changes" : "Create draft"}
          </Button>
          {post && (
            <Button
              block
              variant={live ? "secondary" : "dark"}
              loading={status.isPending}
              disabled={dirty}
              title={dirty ? "Save your changes first" : undefined}
              onClick={() => status.mutate(live ? "draft" : "published")}
            >
              {live ? "Unpublish" : futureDate ? "Schedule" : "Publish"}
            </Button>
          )}
          {dirty && post && <p className="text-xs text-muted">Unsaved changes</p>}
          {publicHref && (
            <Link href={publicHref} target="_blank" className="flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
              <ExternalLink className="size-4" /> View post
            </Link>
          )}
        </section>

        <section className={card}>
          <Label title="Author" hint={<Link href="/admin/blog/authors" className="text-brand hover:underline">Manage authors</Link>}>
            <Select className={input} value={d.authorId} onChange={(val) => set({ authorId: val })}>
              {authors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Label>
          <Label title="Category" hint={<Link href="/admin/blog/categories" className="text-brand hover:underline">Manage categories</Link>}>
            <Select className={input} value={d.categoryId} onChange={(val) => set({ categoryId: val })}>
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Label>
          <div className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between text-sm font-semibold">
              Tags <span className="text-xs font-normal text-muted">{`${d.tags.length}/${BLOG_MAX_TAGS}`}</span>
            </span>
            <TagInput tags={d.tags} onChange={(tags) => set({ tags })} known={knownTags} />
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={d.featured} onChange={(e) => set({ featured: e.target.checked })} />
            <Star className="size-4 text-muted" /> Feature at the top of the blog
          </label>
        </section>

        <section className={card}>
          <span className="text-sm font-semibold">Hero image</span>
          <CoverPick value={d.cover} onChange={(cover) => set({ cover })} />
          {d.cover && (
            <Label title="Alt text" hint="Describe the photo for screen readers.">
              <input className={input} value={d.coverAlt} maxLength={200} onChange={(e) => set({ coverAlt: e.target.value })} />
            </Label>
          )}
        </section>

        {stats && <StatsCard stats={stats} />}

        {post && (
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => {
              if (confirm(`Delete “${post.title}”? This can't be undone.`)) remove.mutate();
            }}
          >
            <Trash2 className="size-4" /> Delete post
          </Button>
        )}
      </aside>
    </div>
  );
}
