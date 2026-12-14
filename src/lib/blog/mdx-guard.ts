import { SAFE_HREF } from "@/contracts/rich-text";
import { blogSlugify } from "@/contracts/blog";

/**
 * Remark plugins for blog MDX. MDX is a programming language: `import`/`export` and `{expressions}`
 * run JavaScript on the server when a post is compiled. Blog posts are limited to markdown plus the
 * components below, so whatever an editor types (or a stolen admin session saves), a post can only
 * produce text, links, images and those components.
 *
 * `blogGuard` rejects, with the line and column:
 * - ESM (`import` / `export`) and `{expressions}`, in text and in attributes;
 * - JSX tags other than the components and a few harmless inline HTML tags;
 * - attributes a component doesn't take (so no `on*`, `style`, `dangerouslySetInnerHTML`, spreads).
 * `blogOutline` adds ids to h2/h3 for the table of contents and counts words for the reading time.
 */

/** Components a post may use, and the props each one takes (string values only). */
export const BLOG_COMPONENTS: Record<string, readonly string[]> = {
  Callout: ["type", "title"],
  Figure: ["src", "alt", "caption"],
  YouTube: ["id", "title"],
  CTA: ["href", "label"],
};

/** Inline HTML tags a post may use, without attributes (except `title` on abbr). */
const INLINE_TAGS: Record<string, readonly string[]> = {
  br: [],
  sup: [],
  sub: [],
  kbd: [],
  mark: [],
  small: [],
  u: [],
  s: [],
  del: [],
  abbr: ["title"],
};

export type OutlineItem = { id: string; text: string; depth: 2 | 3 };
export type Outline = { toc: OutlineItem[]; words: number };

// Minimal mdast shapes (avoids depending on @types/mdast directly).
type Attr = { type: string; name?: string; value?: unknown };
type Node = {
  type: string;
  name?: string | null;
  depth?: number;
  value?: string;
  url?: string;
  attributes?: Attr[];
  children?: Node[];
  data?: Record<string, unknown>;
  position?: unknown;
};
type File = { fail: (reason: string, place?: unknown) => never };

function walk(node: Node, fn: (n: Node) => void) {
  fn(node);
  for (const c of node.children ?? []) walk(c, fn);
}

/** Links: http(s), mailto, tel, or a path on this site / anchor on the page. */
export function safeHref(href: string | undefined | null): string | null {
  if (!href) return null;
  const h = href.trim();
  if (/^\/(?!\/)/.test(h) || h.startsWith("#")) return h;
  return SAFE_HREF.test(h) ? h : null;
}

/** Images: our own uploads or any https URL. */
export function safeImageSrc(src: string | undefined | null): string | null {
  if (!src) return null;
  const s = src.trim();
  if (/^\/media\/[A-Za-z0-9_-]{6,40}$/.test(s)) return s;
  try {
    return new URL(s).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/;
export const safeYouTubeId = (id: string | undefined | null) => (id && YOUTUBE_ID.test(id) ? id : null);

export function blogGuard() {
  return (tree: Node, file: File) => {
    walk(tree, (n) => {
      switch (n.type) {
        case "mdxjsEsm":
          file.fail("`import` and `export` aren't allowed in blog posts", n);
          break;
        case "mdxFlowExpression":
        case "mdxTextExpression":
          file.fail("Curly braces run code in MDX and aren't allowed. To show a brace, write \\{ or \\}", n);
          break;
        case "mdxJsxFlowElement":
        case "mdxJsxTextElement": {
          const name = n.name;
          if (!name) file.fail("Empty tags (<>…</>) aren't allowed", n);
          // Own keys only: `__proto__`, `constructor` and friends are not components.
          const props = Object.hasOwn(BLOG_COMPONENTS, name!) ? BLOG_COMPONENTS[name!] : Object.hasOwn(INLINE_TAGS, name!) ? INLINE_TAGS[name!] : undefined;
          if (!props) {
            const known = [...Object.keys(BLOG_COMPONENTS), ...Object.keys(INLINE_TAGS)].map((t) => `<${t}>`).join(", ");
            file.fail(`<${name}> isn't allowed. Use markdown, or one of: ${known}. To show a < sign, write \\<`, n);
          }
          for (const a of n.attributes ?? []) {
            if (a.type !== "mdxJsxAttribute") file.fail(`<${name}>: {…} spreads aren't allowed`, n);
            if (!props!.includes(a.name!)) file.fail(`<${name}> doesn't take “${a.name}”${props!.length ? ` (it takes: ${props!.join(", ")})` : ""}`, n);
            if (a.value != null && typeof a.value !== "string") file.fail(`<${name} ${a.name}={…}>: use quotes, like ${a.name}="…"`, n);
          }
          break;
        }
      }
    });
  };
}

function textOf(n: Node): string {
  if (typeof n.value === "string" && (n.type === "text" || n.type === "inlineCode")) return n.value;
  return (n.children ?? []).map(textOf).join("");
}

/** Collects h2/h3 headings (giving each a unique id) and the word count into `out`. */
export function blogOutline(out: Outline) {
  return () => (tree: Node) => {
    const used = new Map<string, number>();
    out.toc = [];
    out.words = 0;
    walk(tree, (n) => {
      if (n.type === "text" || n.type === "inlineCode") out.words += (n.value ?? "").split(/\s+/).filter(Boolean).length;
      if (n.type !== "heading" || (n.depth !== 2 && n.depth !== 3)) return;
      const text = textOf(n).trim();
      const base = blogSlugify(text, 60) || "section";
      const seen = used.get(base) ?? 0;
      used.set(base, seen + 1);
      const id = seen ? `${base}-${seen + 1}` : base;
      n.data = { ...(n.data ?? {}), hProperties: { id } };
      out.toc.push({ id, text, depth: n.depth });
    });
  };
}

/** Minutes to read at ~220 words a minute, at least 1. */
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 220));
