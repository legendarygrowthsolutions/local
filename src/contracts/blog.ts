import { z } from "zod";

/**
 * Blog: MDX posts written by superadmins. A post has one author, at most one category and up to
 * ten tags. Bodies are MDX limited to markdown plus the blog's own components (lib/blog/mdx.ts):
 * no imports, exports or `{expressions}`, so stored posts can't run code.
 */

export const BLOG_POST_STATUSES = ["draft", "published"] as const;
export type BlogPostStatus = (typeof BLOG_POST_STATUSES)[number];

export interface BlogAuthorLinks {
  website?: string;
  instagram?: string;
  x?: string;
  linkedin?: string;
}

export interface BlogAuthor {
  id: string;
  slug: string;
  name: string;
  role: string | null;
  bio: string;
  avatarMediaId: string | null;
  links: BlogAuthorLinks;
  createdAt: string;
  updatedAt: string;
}

export interface BlogCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sort: number;
  createdAt: string;
}

export interface BlogTag {
  name: string;
  slug: string;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  /** MDX source. */
  body: string;
  coverMediaId: string | null;
  coverAlt: string | null;
  authorId: string;
  categoryId: string | null;
  tags: BlogTag[];
  featured: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  status: BlogPostStatus;
  /** When it went (or goes) live. A published post with a future date is scheduled. */
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Totals over a period for one post. `d25`…`d100`: readers who scrolled past that share of the article. */
export interface BlogPostStats {
  views: number;
  d25: number;
  d50: number;
  d75: number;
  d100: number;
}

export const BLOG_DEPTHS = [0, 25, 50, 75, 100] as const;
export type BlogDepth = (typeof BLOG_DEPTHS)[number];

// ---------- Admin input ----------

const id = z.string().trim().min(1).max(80);
export const BLOG_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slug = z.string().trim().regex(BLOG_SLUG, "Lowercase letters, numbers and single dashes only").min(2).max(80);
/** An image: an already-stored `/media/<id>` URL, or a new upload as a data URL. */
const image = z.string().max(1_000_000).nullable().optional();
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);
const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Use a full https:// link");
const optUrl = z.union([z.literal(""), httpsUrl]).optional().transform((v) => v || undefined);

/** Most characters a post body may hold (MySQL `text` holds 64 KB). */
export const BLOG_BODY_MAX = 50_000;
export const BLOG_MAX_TAGS = 10;

/** URL form of a tag or name: "Date night & dinner" → "date-night-and-dinner". */
export function blogSlugify(s: string, max = 80) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, max)
    .replace(/-$/, "");
}

/** Post slugs that would clash with the blog's own pages. */
export const RESERVED_POST_SLUGS = ["category", "tag", "author", "page", "rss", "feed", "rss-xml"];

export const BlogPostInputSchema = z.object({
  slug: slug.refine((s) => !RESERVED_POST_SLUGS.includes(s), "That slug is used by a blog page"),
  title: z.string().trim().min(5, "Give the post a title").max(140),
  excerpt: z.string().trim().min(20, "Write a one or two sentence summary").max(400),
  body: z.string().max(BLOG_BODY_MAX, `Keep the post under ${BLOG_BODY_MAX.toLocaleString("en-IN")} characters`).refine((s) => s.trim().length >= 50, "Write the post (at least a paragraph)"),
  cover: image,
  coverAlt: optText(200),
  authorId: id,
  categoryId: id.nullable(),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(BLOG_MAX_TAGS, `Up to ${BLOG_MAX_TAGS} tags`)
    .refine((t) => t.every((x) => blogSlugify(x).length > 0), "Tags need at least one letter or number"),
  featured: z.boolean(),
  seoTitle: optText(70),
  seoDescription: optText(170),
  /** ISO time to go live; null = now when published. */
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type BlogPostInput = z.input<typeof BlogPostInputSchema>;
export type BlogPostInputParsed = z.output<typeof BlogPostInputSchema>;

export const BlogPostStatusInputSchema = z.object({ status: z.enum(BLOG_POST_STATUSES) });

export const BlogAuthorInputSchema = z.object({
  slug,
  name: z.string().trim().min(2, "Name the author").max(80),
  role: optText(80),
  bio: z.string().trim().min(20, "Write a short bio (a sentence or two)").max(1500),
  avatar: image,
  links: z.object({ website: optUrl, instagram: optUrl, x: optUrl, linkedin: optUrl }),
});
export type BlogAuthorInput = z.input<typeof BlogAuthorInputSchema>;

export const BlogCategoryInputSchema = z.object({
  slug,
  name: z.string().trim().min(2, "Name the category").max(60),
  description: optText(300),
  sort: z.number().int().min(0).max(999),
});
export type BlogCategoryInput = z.input<typeof BlogCategoryInputSchema>;

export const BlogPreviewInputSchema = z.object({ body: z.string().max(BLOG_BODY_MAX) });

export const BlogDepthInputSchema = z.object({
  postId: id,
  depth: z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(75), z.literal(100)]),
});
