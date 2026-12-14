import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Info, Lightbulb } from "lucide-react";
import { safeHref, safeImageSrc, safeYouTubeId } from "@/lib/blog/mdx-guard";
import { cn } from "@/lib/utils";

/**
 * How blog MDX renders. Markdown elements are styled here (there's no typography plugin), and the
 * components a post may use (lib/blog/mdx-guard.ts: BLOG_COMPONENTS) are defined at the bottom.
 * Links and images are checked again at render time, so a markdown `[x](javascript:…)` renders as text.
 */

type P<T extends keyof React.JSX.IntrinsicElements> = ComponentProps<T>;

function A({ href, children }: P<"a">) {
  const safe = safeHref(href);
  if (!safe) return <span>{children}</span>;
  const external = /^https?:\/\//.test(safe);
  const cls = "font-medium text-brand underline decoration-brand/30 underline-offset-[3px] hover:decoration-brand";
  if (!external && safe.startsWith("/")) {
    return (
      <Link href={safe} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <a href={safe} className={cls} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
  );
}

function Img({ src, alt }: P<"img">) {
  const safe = safeImageSrc(typeof src === "string" ? src : null);
  if (!safe) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={safe} alt={alt ?? ""} loading="lazy" className="my-2 w-full rounded-2xl border border-line object-cover" />;
}

function H({ level, id, children }: { level: 2 | 3 | 4; id?: string; children?: ReactNode }) {
  const cls = {
    2: "mt-6 scroll-mt-24 font-display text-[26px] font-medium leading-tight md:text-[32px]",
    3: "mt-4 scroll-mt-24 font-display text-[21px] font-medium leading-snug md:text-[24px]",
    4: "mt-2 text-lg font-semibold",
  }[level];
  const Tag = `h${level}` as const;
  return (
    <Tag id={id} className={cn(cls, "group")}>
      {children}
      {id && (
        <a href={`#${id}`} className="ml-2 text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-label="Link to this section">
          #
        </a>
      )}
    </Tag>
  );
}

const CALLOUT = {
  note: { icon: Info, cls: "border-line-strong bg-field", label: "Note" },
  tip: { icon: Lightbulb, cls: "border-free/30 bg-free-tint", label: "Tip" },
  warning: { icon: AlertTriangle, cls: "border-warn/30 bg-warn-tint", label: "Heads up" },
} as const;

/** `<Callout type="tip" title="Book early">…</Callout>`: type is note (default), tip or warning. */
export function Callout({ type, title, children }: { type?: string; title?: string; children?: ReactNode }) {
  const c = CALLOUT[(type as keyof typeof CALLOUT) ?? "note"] ?? CALLOUT.note;
  const Icon = c.icon;
  return (
    <aside className={cn("flex gap-3 rounded-2xl border p-4", c.cls)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="flex min-w-0 flex-col gap-2 text-[15px] leading-relaxed [&>p]:m-0">
        <p className="font-semibold">{title || c.label}</p>
        {children}
      </div>
    </aside>
  );
}

/** `<Figure src="/media/…" alt="…" caption="…" />` */
export function Figure({ src, alt, caption }: { src?: string; alt?: string; caption?: string }) {
  const safe = safeImageSrc(src);
  if (!safe) return null;
  return (
    <figure className="flex flex-col gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={safe} alt={alt ?? ""} loading="lazy" className="w-full rounded-2xl border border-line object-cover" />
      {caption && <figcaption className="text-center text-sm text-muted">{caption}</figcaption>}
    </figure>
  );
}

/** `<YouTube id="dQw4w9WgXcQ" title="…" />`, embedded from youtube-nocookie.com. */
export function YouTube({ id, title }: { id?: string; title?: string }) {
  const safe = safeYouTubeId(id);
  if (!safe) return null;
  return (
    <div className="aspect-video w-full overflow-hidden rounded-2xl border border-line bg-field">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${safe}`}
        title={title || "YouTube video"}
        loading="lazy"
        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="size-full"
      />
    </div>
  );
}

/** `<CTA href="/nagpur" label="See what's on" />`: a button-style link. */
export function CTA({ href, label, children }: { href?: string; label?: string; children?: ReactNode }) {
  const safe = safeHref(href);
  if (!safe) return null;
  const cls = "inline-flex h-11 w-fit items-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-surface hover:opacity-90";
  const inner = (
    <>
      {label || children || "Learn more"} <ArrowRight className="size-4" aria-hidden />
    </>
  );
  return safe.startsWith("/") ? (
    <Link href={safe} className={cls}>
      {inner}
    </Link>
  ) : (
    <a href={safe} className={cls} target="_blank" rel="noopener noreferrer">
      {inner}
    </a>
  );
}

export const mdxComponents = {
  // A post's title is the page's h1, so a `#` heading in the body renders as h2.
  h1: (p: P<"h1">) => <H level={2} id={p.id}>{p.children}</H>,
  h2: (p: P<"h2">) => <H level={2} id={p.id}>{p.children}</H>,
  h3: (p: P<"h3">) => <H level={3} id={p.id}>{p.children}</H>,
  h4: (p: P<"h4">) => <H level={4}>{p.children}</H>,
  h5: (p: P<"h5">) => <H level={4}>{p.children}</H>,
  h6: (p: P<"h6">) => <H level={4}>{p.children}</H>,
  p: (p: P<"p">) => <p>{p.children}</p>,
  a: A,
  img: Img,
  ul: (p: P<"ul">) => <ul className={cn("flex list-disc flex-col gap-1.5 pl-6 marker:text-muted", p.className?.includes("contains-task-list") && "list-none pl-1")}>{p.children}</ul>,
  ol: (p: P<"ol">) => <ol className="flex list-decimal flex-col gap-1.5 pl-6 marker:text-muted">{p.children}</ol>,
  li: (p: P<"li">) => <li className="pl-1 [&>input]:mr-2 [&>p]:m-0">{p.children}</li>,
  input: (p: P<"input">) => (p.type === "checkbox" ? <input type="checkbox" checked={!!p.checked} disabled readOnly className="align-middle" /> : null),
  blockquote: (p: P<"blockquote">) => <blockquote className="border-l-4 border-brand pl-4 font-display text-[20px] leading-snug text-ink md:text-[22px] [&>p]:m-0">{p.children}</blockquote>,
  hr: () => <hr className="my-4 border-line" />,
  strong: (p: P<"strong">) => <strong className="font-semibold text-ink">{p.children}</strong>,
  em: (p: P<"em">) => <em>{p.children}</em>,
  del: (p: P<"del">) => <del className="text-muted">{p.children}</del>,
  code: (p: P<"code">) => <code className="rounded-md bg-field px-1.5 py-0.5 font-mono text-[0.88em] text-ink [pre_&]:bg-transparent [pre_&]:p-0">{p.children}</code>,
  pre: (p: P<"pre">) => <pre className="overflow-x-auto rounded-2xl border border-line bg-field p-4 text-sm leading-relaxed">{p.children}</pre>,
  table: (p: P<"table">) => (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full text-left text-[15px]">{p.children}</table>
    </div>
  ),
  th: (p: P<"th">) => <th className="border-b border-line bg-field px-3 py-2 font-semibold" style={p.style}>{p.children}</th>,
  td: (p: P<"td">) => <td className="border-b border-line px-3 py-2 align-top [tr:last-child_&]:border-0" style={p.style}>{p.children}</td>,
  mark: (p: P<"mark">) => <mark className="rounded bg-brand-soft px-1 text-ink">{p.children}</mark>,
  kbd: (p: P<"kbd">) => <kbd className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[0.85em]">{p.children}</kbd>,
  Callout,
  Figure,
  YouTube,
  CTA,
};
