import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, AtSign, Globe, Link2 } from "lucide-react";
import type { BlogAuthorView, BlogCard } from "@/services/blog";
import { Cover } from "@/components/ui/cover";
import { formatDate, fromISO } from "@/lib/time";
import { cn } from "@/lib/utils";

/** Server-rendered pieces shared by the blog's pages. */

const toneOf = (id: string) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
export const blogDate = (iso: string) => formatDate(fromISO(iso).ymd, true).replace(/^\w+, /, "");

export function AuthorAvatar({ author, size = 40, className }: { author: Pick<BlogAuthorView, "name" | "avatar">; size?: number; className?: string }) {
  const initials = author.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return author.avatar ? (
    <Image src={author.avatar} alt="" width={size} height={size} className={cn("shrink-0 rounded-full border border-line object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full bg-ink font-semibold text-surface", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  );
}

export function PostMeta({ card, className }: { card: BlogCard; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted", className)}>
      <span className="font-semibold text-ink">{card.author.name}</span>
      <span aria-hidden>·</span>
      <time dateTime={card.publishedAt}>{blogDate(card.publishedAt)}</time>
      <span aria-hidden>·</span>
      <span>{card.minutes} min read</span>
    </p>
  );
}

export function CategoryChip({ category, className }: { category: BlogCard["category"]; className?: string }) {
  if (!category) return null;
  return (
    <Link href={category.href} className={cn("relative z-10 w-fit text-xs font-semibold text-brand hover:underline", className)}>
      {category.name}
    </Link>
  );
}

/** Grid card. The whole card is a link (the title's ::after covers it); the category link sits above it. */
export function PostCard({ card, priority }: { card: BlogCard; priority?: boolean }) {
  return (
    <article className="group relative flex flex-col gap-3">
      <Cover
        media={card.cover ? [card.cover] : []}
        tone={toneOf(card.id)}
        icon="BookOpen"
        alt={card.coverAlt}
        priority={priority}
        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 380px"
        className="aspect-[16/10] w-full rounded-2xl transition-opacity group-hover:opacity-90"
      />
      <CategoryChip category={card.category} />
      <h3 className="font-display text-[21px] font-medium leading-snug">
        <Link href={card.href} className="after:absolute after:inset-0 group-hover:text-brand-ink">
          {card.title}
        </Link>
      </h3>
      <p className="line-clamp-2 text-[15px] leading-relaxed text-ink-2">{card.excerpt}</p>
      <PostMeta card={card} />
    </article>
  );
}

/** The blog front page's lead story. */
export function LeadCard({ card }: { card: BlogCard }) {
  return (
    <article className="group relative grid gap-5 md:grid-cols-[1.35fr_1fr] md:items-center md:gap-8">
      <Cover
        media={card.cover ? [card.cover] : []}
        tone={toneOf(card.id)}
        icon="BookOpen"
        alt={card.coverAlt}
        priority
        sizes="(max-width: 768px) 100vw, 720px"
        className="aspect-[16/10] w-full rounded-3xl transition-opacity group-hover:opacity-90"
      />
      <div className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-xs font-semibold">
          {card.featured && <span className="rounded-full bg-ink px-2 py-0.5 text-surface">Featured</span>}
          <CategoryChip category={card.category} />
        </p>
        <h2 className="font-display text-[30px] font-medium leading-[1.08] md:text-[40px]">
          <Link href={card.href} className="after:absolute after:inset-0 group-hover:text-brand-ink">
            {card.title}
          </Link>
        </h2>
        <p className="text-base leading-relaxed text-ink-2 md:text-[17px]">{card.excerpt}</p>
        <div className="flex items-center gap-2.5">
          <AuthorAvatar author={card.author} size={32} />
          <PostMeta card={card} />
        </div>
      </div>
    </article>
  );
}

export function PostGrid({ cards, priorityFirst }: { cards: BlogCard[]; priorityFirst?: boolean }) {
  return (
    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((c, i) => (
        <PostCard key={c.id} card={c} priority={priorityFirst && i < 3} />
      ))}
    </div>
  );
}

export function EmptyBlog({ text }: { text: string }) {
  return <p className="rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-12 text-center text-muted">{text}</p>;
}

export function Pager({ path, page, pages }: { path: string; page: number; pages: number }) {
  if (pages <= 1) return null;
  const href = (p: number) => (p <= 1 ? path : `${path}?page=${p}`);
  const btn = "inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong px-4 text-sm font-semibold hover:bg-field";
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line pt-6">
      {page > 1 ? (
        <Link href={href(page - 1)} className={btn} rel="prev">
          <ArrowLeft className="size-4" /> Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} className={btn} rel="next">
          Older <ArrowRight className="size-4" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function linkIcon(k: string) {
  if (k === "website") return Globe;
  if (k === "instagram" || k === "x") return AtSign;
  return Link2;
}
const LINK_LABEL: Record<string, string> = { website: "Website", instagram: "Instagram", x: "X", linkedin: "LinkedIn" };

export function AuthorLinks({ links }: { links: BlogAuthorView["links"] }) {
  const entries = Object.entries(links).filter(([, v]) => v) as [string, string][];
  if (!entries.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {entries.map(([k, v]) => {
        const Icon = linkIcon(k);
        return (
          <li key={k}>
            <a href={v} target="_blank" rel="noopener noreferrer me" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-semibold hover:bg-field">
              <Icon className="size-3.5" aria-hidden /> {LINK_LABEL[k] ?? k}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** "About the author", at the foot of a post. */
export function AuthorBox({ author }: { author: BlogAuthorView }) {
  return (
    <section aria-labelledby="about-author" className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 sm:flex-row sm:p-6">
      <AuthorAvatar author={author} size={72} />
      <div className="flex min-w-0 flex-col gap-2">
        <h2 id="about-author" className="text-xs font-semibold text-muted">
          About the author
        </h2>
        <p className="font-display text-[22px] font-medium leading-tight">
          <Link href={author.href} className="hover:text-brand-ink">
            {author.name}
          </Link>
          {author.role && <span className="ml-2 font-sans text-sm font-normal text-muted">{author.role}</span>}
        </p>
        <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{author.bio}</p>
        <div className="flex flex-wrap items-center gap-3">
          <AuthorLinks links={author.links} />
          <Link href={author.href} className="text-sm font-semibold text-brand hover:underline">
            More from {author.name.split(" ")[0]} →
          </Link>
        </div>
      </div>
    </section>
  );
}

export function BlogBreadcrumb({ trail }: { trail: { name: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[13px] text-muted">
      {trail.map((t, i) => (
        <span key={i}>
          {i > 0 && <span aria-hidden> / </span>}
          {t.href ? (
            <Link href={t.href} className="hover:text-ink">
              {t.name}
            </Link>
          ) : (
            <span>{t.name}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
