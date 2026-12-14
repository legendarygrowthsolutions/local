import "server-only";
import {
  BlogAuthorInputSchema,
  BlogCategoryInputSchema,
  BlogPostInputSchema,
  blogSlugify,
  type BlogAuthor,
  type BlogAuthorInput,
  type BlogCategory,
  type BlogCategoryInput,
  type BlogDepth,
  type BlogPost,
  type BlogPostInput,
  type BlogPostStats,
  type BlogPostStatus,
  type BlogTag,
  type User,
} from "@/contracts";
import { newId } from "@/lib/crypto";
import { compileBlogMdx } from "@/lib/blog/mdx";
import { readingMinutes } from "@/lib/blog/mdx-guard";
import { todayIST } from "@/lib/time";
import { repo } from "@/repositories";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { storeImages } from "./media";

/**
 * Blog: MDX posts by superadmins, with authors, categories and tags.
 *
 * - A post is live when it's published and its `publishedAt` has passed; a future date schedules it.
 * - Bodies are compiled on save, so a post that doesn't compile (or uses code, see lib/blog/mdx-guard.ts)
 *   is refused with the line it broke on, and a stored post always renders.
 * - Readers' scroll depth (25 / 50 / 75 / 100% of the article) is counted per post and day.
 *
 * Writes are superadmin-only (checked here as well as in the API routes).
 */

export const BLOG_PAGE_SIZE = 12;
export const blogPath = (slug: string) => `/blog/${slug}`;
export const blogCategoryPath = (slug: string) => `/blog/category/${slug}`;
export const blogTagPath = (slug: string) => `/blog/tag/${slug}`;
export const blogAuthorPath = (slug: string) => `/blog/author/${slug}`;

const mediaUrl = (id: string | null) => (id ? `/media/${id}` : null);
const mediaIdOf = (url: string) => url.replace(/^\/media\//, "");

function assertAdmin(actor: Pick<User, "role">) {
  if (actor.role !== "admin") throw forbidden("Superadmins only");
}

async function imageId(ownerId: string, src: string | null | undefined): Promise<string | null> {
  if (!src) return null;
  const [url] = await storeImages(ownerId, [src]);
  return mediaIdOf(url);
}

export const isLive = (p: Pick<BlogPost, "status" | "publishedAt">, now = new Date()) =>
  p.status === "published" && !!p.publishedAt && Date.parse(p.publishedAt) <= now.getTime();

export type BlogPostState = "draft" | "scheduled" | "published";
export const postState = (p: Pick<BlogPost, "status" | "publishedAt">, now = new Date()): BlogPostState =>
  p.status !== "published" ? "draft" : isLive(p, now) ? "published" : "scheduled";

/** Rough reading time from the source, for cards (the post page counts from the compiled tree). */
function quickMinutes(body: string) {
  const words = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`|[\]()-]/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return readingMinutes(words);
}

function normaliseTags(tags: string[]): BlogTag[] {
  const out = new Map<string, BlogTag>();
  for (const t of tags) {
    const name = t.trim().replace(/\s+/g, " ");
    const slug = blogSlugify(name, 60);
    if (slug && !out.has(slug)) out.set(slug, { name, slug });
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Superadmin: posts
// ---------------------------------------------------------------------------

/** Create (no id) or update a post. Status is left alone; publish with `setBlogPostStatus`. */
export async function saveBlogPost(actor: User, raw: BlogPostInput, id?: string, now = new Date()): Promise<BlogPost> {
  assertAdmin(actor);
  const input = BlogPostInputSchema.parse(raw);
  const existing = id ? await repo.blog.posts.byId(id) : null;
  if (id && !existing) throw notFound("Post not found");
  if (!(await repo.blog.authors.byId(input.authorId))) throw badRequest("Pick an author", "blog_author");
  if (input.categoryId && !(await repo.blog.categories.byId(input.categoryId))) throw badRequest("Pick a category, or none", "blog_category");
  const clash = await repo.blog.posts.bySlug(input.slug);
  if (clash && clash.id !== id) throw conflict(`Another post already uses /blog/${input.slug}`, "blog_slug_taken");
  const compiled = await compileBlogMdx(input.body);
  if (!compiled.ok) throw badRequest(`The post body has a problem. ${compiled.error}`, "blog_mdx");

  const at = now.toISOString();
  const fields = {
    slug: input.slug,
    title: input.title,
    excerpt: input.excerpt,
    body: input.body,
    coverMediaId: await imageId(actor.id, input.cover),
    coverAlt: input.coverAlt,
    authorId: input.authorId,
    categoryId: input.categoryId,
    tags: normaliseTags(input.tags),
    featured: input.featured,
    seoTitle: input.seoTitle,
    seoDescription: input.seoDescription,
    // An explicit date always wins; otherwise a published post keeps the date it went live.
    publishedAt: input.publishedAt ? new Date(input.publishedAt).toISOString() : existing?.status === "published" ? existing.publishedAt : null,
    updatedAt: at,
  };
  if (existing) {
    await repo.blog.posts.update(existing.id, fields);
    return (await repo.blog.posts.byId(existing.id))!;
  }
  const postId = newId("post");
  await repo.blog.posts.insert({ id: postId, ...fields, status: "draft", createdAt: at });
  return (await repo.blog.posts.byId(postId))!;
}

export async function setBlogPostStatus(actor: User, id: string, status: BlogPostStatus, now = new Date()): Promise<BlogPost> {
  assertAdmin(actor);
  const p = await repo.blog.posts.byId(id);
  if (!p) throw notFound("Post not found");
  if (status === p.status) return p;
  const at = now.toISOString();
  await repo.blog.posts.update(id, status === "published" ? { status, publishedAt: p.publishedAt ?? at, updatedAt: at } : { status, updatedAt: at });
  return (await repo.blog.posts.byId(id))!;
}

export async function deleteBlogPost(actor: User, id: string) {
  assertAdmin(actor);
  if (!(await repo.blog.posts.byId(id))) throw notFound("Post not found");
  await repo.blog.posts.remove(id);
}

/** Render a draft body for the editor's preview. Returns the compile error instead of throwing. */
export async function previewBlogBody(actor: User, body: string) {
  assertAdmin(actor);
  return compileBlogMdx(body);
}

const EMPTY_STATS: BlogPostStats = { views: 0, d25: 0, d50: 0, d75: 0, d100: 0 };

export async function listBlogPostsAdmin(now = new Date()) {
  const [posts, authors, categories, stats] = await Promise.all([repo.blog.posts.list(), repo.blog.authors.list(), repo.blog.categories.list(), repo.blog.stats.totals("0000-00-00")]);
  const author = new Map(authors.map((a) => [a.id, a]));
  const category = new Map(categories.map((c) => [c.id, c]));
  return posts.map((p) => ({
    id: p.id,
    slug: p.slug,
    title: p.title,
    state: postState(p, now),
    publishedAt: p.publishedAt,
    updatedAt: p.updatedAt,
    featured: p.featured,
    authorName: author.get(p.authorId)?.name ?? "—",
    categoryName: p.categoryId ? (category.get(p.categoryId)?.name ?? null) : null,
    tags: p.tags,
    stats: stats.get(p.id) ?? EMPTY_STATS,
    publicHref: isLive(p, now) ? blogPath(p.slug) : null,
  }));
}
export type BlogPostAdminRow = Awaited<ReturnType<typeof listBlogPostsAdmin>>[number];

/** Authors, categories and tags already in use, for the post editor. */
export async function blogEditorOptions() {
  const [authors, categories, posts] = await Promise.all([repo.blog.authors.list(), repo.blog.categories.list(), repo.blog.posts.list()]);
  const tags = new Map<string, string>();
  for (const p of posts) for (const t of p.tags) if (!tags.has(t.slug)) tags.set(t.slug, t.name);
  return {
    authors: authors.map((a) => ({ id: a.id, name: a.name })),
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    knownTags: [...tags.values()].sort((a, b) => a.localeCompare(b)),
  };
}

// ---------------------------------------------------------------------------
// Superadmin: authors and categories
// ---------------------------------------------------------------------------

export async function saveBlogAuthor(actor: User, raw: BlogAuthorInput, id?: string, now = new Date()): Promise<BlogAuthor> {
  assertAdmin(actor);
  const input = BlogAuthorInputSchema.parse(raw);
  const existing = id ? await repo.blog.authors.byId(id) : null;
  if (id && !existing) throw notFound("Author not found");
  const clash = await repo.blog.authors.bySlug(input.slug);
  if (clash && clash.id !== id) throw conflict(`Another author already uses /blog/author/${input.slug}`, "blog_author_slug_taken");
  const at = now.toISOString();
  const links = Object.fromEntries(Object.entries(input.links).filter(([, v]) => v));
  const fields = { slug: input.slug, name: input.name, role: input.role, bio: input.bio, avatarMediaId: await imageId(actor.id, input.avatar), links, updatedAt: at };
  if (existing) {
    await repo.blog.authors.update(existing.id, fields);
    return (await repo.blog.authors.byId(existing.id))!;
  }
  const a: BlogAuthor = { id: newId("author"), ...fields, createdAt: at };
  await repo.blog.authors.insert(a);
  return a;
}

export async function deleteBlogAuthor(actor: User, id: string) {
  assertAdmin(actor);
  if (!(await repo.blog.authors.byId(id))) throw notFound("Author not found");
  const n = await repo.blog.posts.countBy({ authorId: id });
  if (n) throw conflict(`This author has ${n} ${n === 1 ? "post" : "posts"}. Move them to another author first.`, "blog_author_in_use");
  await repo.blog.authors.remove(id);
}

export async function listBlogAuthorsAdmin() {
  const authors = await repo.blog.authors.list();
  return Promise.all(authors.map(async (a) => ({ ...a, avatar: mediaUrl(a.avatarMediaId), posts: await repo.blog.posts.countBy({ authorId: a.id }) })));
}

export async function saveBlogCategory(actor: User, raw: BlogCategoryInput, id?: string, now = new Date()): Promise<BlogCategory> {
  assertAdmin(actor);
  const input = BlogCategoryInputSchema.parse(raw);
  const existing = id ? await repo.blog.categories.byId(id) : null;
  if (id && !existing) throw notFound("Category not found");
  const clash = await repo.blog.categories.bySlug(input.slug);
  if (clash && clash.id !== id) throw conflict(`Another category already uses /blog/category/${input.slug}`, "blog_category_slug_taken");
  const fields = { slug: input.slug, name: input.name, description: input.description, sort: input.sort };
  if (existing) {
    await repo.blog.categories.update(existing.id, fields);
    return (await repo.blog.categories.byId(existing.id))!;
  }
  const c: BlogCategory = { id: newId("bcat"), ...fields, createdAt: now.toISOString() };
  await repo.blog.categories.insert(c);
  return c;
}

export async function deleteBlogCategory(actor: User, id: string) {
  assertAdmin(actor);
  if (!(await repo.blog.categories.byId(id))) throw notFound("Category not found");
  const n = await repo.blog.posts.countBy({ categoryId: id });
  if (n) throw conflict(`${n} ${n === 1 ? "post is" : "posts are"} in this category. Move them first.`, "blog_category_in_use");
  await repo.blog.categories.remove(id);
}

export async function listBlogCategoriesAdmin() {
  const categories = await repo.blog.categories.list();
  return Promise.all(categories.map(async (c) => ({ ...c, posts: await repo.blog.posts.countBy({ categoryId: c.id }) })));
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

export type BlogAuthorView = { id: string; slug: string; name: string; role: string | null; bio: string; avatar: string | null; links: BlogAuthor["links"]; href: string };
export type BlogCard = {
  id: string;
  slug: string;
  href: string;
  title: string;
  excerpt: string;
  cover: string | null;
  coverAlt: string;
  publishedAt: string;
  minutes: number;
  featured: boolean;
  author: BlogAuthorView;
  category: { name: string; slug: string; href: string } | null;
  tags: (BlogTag & { href: string })[];
};

const authorView = (a: BlogAuthor): BlogAuthorView => ({
  id: a.id,
  slug: a.slug,
  name: a.name,
  role: a.role,
  bio: a.bio,
  avatar: mediaUrl(a.avatarMediaId),
  links: a.links,
  href: blogAuthorPath(a.slug),
});

async function lookups() {
  const [authors, categories] = await Promise.all([repo.blog.authors.list(), repo.blog.categories.list()]);
  return { authors: new Map(authors.map((a) => [a.id, a])), categories: new Map(categories.map((c) => [c.id, c])), categoryList: categories };
}

function toCard(p: BlogPost, l: Awaited<ReturnType<typeof lookups>>): BlogCard | null {
  const a = l.authors.get(p.authorId);
  if (!a) return null;
  const c = p.categoryId ? l.categories.get(p.categoryId) : null;
  return {
    id: p.id,
    slug: p.slug,
    href: blogPath(p.slug),
    title: p.title,
    excerpt: p.excerpt,
    cover: mediaUrl(p.coverMediaId),
    coverAlt: p.coverAlt ?? "",
    publishedAt: p.publishedAt!,
    minutes: quickMinutes(p.body),
    featured: p.featured,
    author: authorView(a),
    category: c ? { name: c.name, slug: c.slug, href: blogCategoryPath(c.slug) } : null,
    tags: p.tags.map((t) => ({ ...t, href: blogTagPath(t.slug) })),
  };
}

async function liveCards(filter: Parameters<typeof repo.blog.posts.list>[0], now: Date) {
  const [posts, l] = await Promise.all([repo.blog.posts.list({ ...filter, status: "published" }), lookups()]);
  return { cards: posts.filter((p) => isLive(p, now)).flatMap((p) => toCard(p, l) ?? []), l };
}

function paginate<T>(items: T[], page: number) {
  const pages = Math.max(1, Math.ceil(items.length / BLOG_PAGE_SIZE));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { items: items.slice((p - 1) * BLOG_PAGE_SIZE, p * BLOG_PAGE_SIZE), page: p, pages, total: items.length };
}

/** The blog's front page: a lead story (newest featured post, else newest) and the rest, paged. */
export async function getBlogHome(page = 1, now = new Date()) {
  const { cards, l } = await liveCards({}, now);
  // The lead is left out of the paged list on every page, so it isn't repeated on page 2.
  const leadCard = cards.find((c) => c.featured) ?? cards[0] ?? null;
  const lead = page <= 1 ? leadCard : null;
  const rest = cards.filter((c) => c.id !== leadCard?.id);
  const used = new Set(cards.map((c) => c.category?.slug).filter(Boolean));
  return { lead, ...paginate(rest, page), categories: l.categoryList.filter((c) => used.has(c.slug)).map((c) => ({ name: c.name, slug: c.slug, href: blogCategoryPath(c.slug) })) };
}

export async function getBlogCategoryPage(slug: string, page = 1, now = new Date()) {
  const category = await repo.blog.categories.bySlug(slug);
  if (!category) return null;
  const { cards } = await liveCards({ categoryId: category.id }, now);
  return { category, path: blogCategoryPath(category.slug), ...paginate(cards, page) };
}

export async function getBlogTagPage(slug: string, page = 1, now = new Date()) {
  const { cards } = await liveCards({ tagSlug: slug }, now);
  if (!cards.length) return null;
  const tag = cards[0].tags.find((t) => t.slug === slug) ?? { name: slug, slug };
  return { tag: { name: tag.name, slug: tag.slug }, path: blogTagPath(slug), ...paginate(cards, page) };
}

export async function getBlogAuthorPage(slug: string, page = 1, now = new Date()) {
  const author = await repo.blog.authors.bySlug(slug);
  if (!author) return null;
  const { cards } = await liveCards({ authorId: author.id }, now);
  return { author: authorView(author), path: blogAuthorPath(author.slug), ...paginate(cards, page) };
}

/** A live post with everything its page shows. Null for drafts, scheduled posts and unknown slugs. */
export async function getPublicPost(slug: string, now = new Date()) {
  const post = await repo.blog.posts.bySlug(slug);
  if (!post || !isLive(post, now)) return null;
  const l = await lookups();
  const card = toCard(post, l);
  if (!card) return null;
  const compiled = await compileBlogMdx(post.body);
  if (!compiled.ok) {
    // Bodies are checked on save, so this only happens if the compiler's rules change under a stored post.
    console.error(`[blog] post ${post.id} no longer compiles: ${compiled.error}`);
    return null;
  }
  // Related: same category first, then shared tags, newest first.
  const { cards } = await liveCards({}, now);
  const tagSet = new Set(post.tags.map((t) => t.slug));
  const score = (c: BlogCard) => (c.category && c.category.slug === card.category?.slug ? 2 : 0) + c.tags.filter((t) => tagSet.has(t.slug)).length;
  const related = cards
    .filter((c) => c.id !== post.id)
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3)
    .map((x) => x.c);
  const idx = cards.findIndex((c) => c.id === post.id);
  return {
    post,
    card: { ...card, minutes: compiled.post.minutes },
    compiled: compiled.post,
    path: blogPath(post.slug),
    related: related.length ? related : cards.filter((c) => c.id !== post.id).slice(0, 3),
    newer: idx > 0 ? cards[idx - 1] : null,
    older: idx >= 0 && idx < cards.length - 1 ? cards[idx + 1] : null,
  };
}
export type PublicBlogPost = NonNullable<Awaited<ReturnType<typeof getPublicPost>>>;

/** Live posts for the RSS feed, newest first. */
export async function blogFeed(now = new Date(), limit = 30) {
  return (await liveCards({}, now)).cards.slice(0, limit);
}

/** Sitemap entries: the blog index, every live post, and categories / tags / authors with a live post. */
export async function blogIndexablePaths(now = new Date()): Promise<{ path: string; priority: number; lastModified?: string }[]> {
  const [{ cards }, posts] = await Promise.all([liveCards({}, now), repo.blog.posts.list({ status: "published" })]);
  if (!cards.length) return [];
  const updated = new Map(posts.map((p) => [p.id, p.updatedAt]));
  const out: { path: string; priority: number; lastModified?: string }[] = [{ path: "/blog", priority: 0.7, lastModified: updated.get(cards[0].id) }];
  const extra = new Set<string>();
  for (const c of cards) {
    out.push({ path: c.href, priority: 0.6, lastModified: updated.get(c.id) });
    if (c.category) extra.add(c.category.href);
    extra.add(c.author.href);
    for (const t of c.tags) extra.add(t.href);
  }
  for (const path of extra) out.push({ path, priority: 0.4 });
  return out;
}

/** Count a view (depth 0) or a scroll milestone on a live post. Unknown or unpublished posts are ignored. */
export async function recordBlogDepth(postId: string, depth: BlogDepth, now = new Date()) {
  const p = await repo.blog.posts.byId(postId);
  if (!p || !isLive(p, now)) return false;
  await repo.blog.stats.record(postId, todayIST(now), depth);
  return true;
}
