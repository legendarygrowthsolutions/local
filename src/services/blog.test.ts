import { beforeAll, describe, expect, it } from "vitest";
import type { BlogAuthor, BlogCategory, BlogPostInput, User } from "@/contracts";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { ServiceError } from "./errors";
import {
  blogIndexablePaths,
  deleteBlogAuthor,
  deleteBlogCategory,
  getBlogAuthorPage,
  getBlogCategoryPage,
  getBlogHome,
  getBlogTagPage,
  getPublicPost,
  listBlogPostsAdmin,
  recordBlogDepth,
  saveBlogAuthor,
  saveBlogCategory,
  saveBlogPost,
  setBlogPostStatus,
} from "./blog";

const now = setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

let admin: User;
let guest: User;
let author: BlogAuthor;
let category: BlogCategory;
let n = 0;

const body = "## Why\n\nA paragraph long enough to pass the minimum length check for a post body.\n\n## How\n\nMore words.";
const input = (patch: Partial<BlogPostInput> = {}): BlogPostInput => ({
  slug: `post-${++n}`,
  title: "A test post title",
  excerpt: "A summary long enough to pass validation.",
  body,
  cover: null,
  coverAlt: null,
  authorId: author.id,
  categoryId: category.id,
  tags: ["Nightlife", "nightlife", "Date night"],
  featured: false,
  seoTitle: null,
  seoDescription: null,
  publishedAt: null,
  ...patch,
});

beforeAll(async () => {
  admin = await makeUser({ role: "admin" });
  guest = await makeUser();
  author = await saveBlogAuthor(admin, { slug: "test-author", name: "Test Author", role: "Editor", bio: "Writes the posts the test suite reads.", avatar: null, links: { website: "https://example.com" } }, undefined, now);
  category = await saveBlogCategory(admin, { slug: "stories", name: "Stories", description: null, sort: 0 }, undefined, now);
});

describe("blog", () => {
  it("only superadmins write", async () => {
    expect((await err(saveBlogPost(guest, input(), undefined, now)))?.status).toBe(403);
    expect((await err(saveBlogAuthor(guest, { slug: "x-y", name: "X Y", bio: "A bio that is long enough.", avatar: null, links: {} })))?.status).toBe(403);
  });

  it("saves drafts, dedupes tags, and keeps drafts off the public pages", async () => {
    const p = await saveBlogPost(admin, input(), undefined, now);
    expect(p.status).toBe("draft");
    expect(p.tags).toEqual([
      { name: "Nightlife", slug: "nightlife" },
      { name: "Date night", slug: "date-night" },
    ]);
    expect(await getPublicPost(p.slug, now)).toBeNull();
  });

  it("refuses MDX that would run code, naming the line", async () => {
    const e = await err(saveBlogPost(admin, input({ body: body + "\n\n{process.env.SECRET}" }), undefined, now));
    expect(e?.code).toBe("blog_mdx");
    expect(e?.message).toMatch(/Line 9/);
  });

  it("refuses a slug another post uses, and reserved slugs", async () => {
    const p = await saveBlogPost(admin, input(), undefined, now);
    expect((await err(saveBlogPost(admin, input({ slug: p.slug }), undefined, now)))?.code).toBe("blog_slug_taken");
    await expect(saveBlogPost(admin, input({ slug: "category" }), undefined, now)).rejects.toThrow();
  });

  it("publishes, schedules and lists live posts with author, category and tags", async () => {
    const live = await saveBlogPost(admin, input({ featured: true, tags: ["Launch"] }), undefined, now);
    await setBlogPostStatus(admin, live.id, "published", now);
    const later = new Date(now.getTime() + 86400_000).toISOString();
    const scheduled = await saveBlogPost(admin, input({ publishedAt: later }), undefined, now);
    await setBlogPostStatus(admin, scheduled.id, "published", now);

    const page = await getPublicPost(live.slug, now);
    expect(page?.card.author.name).toBe("Test Author");
    expect(page?.compiled.toc.map((t) => t.id)).toEqual(["why", "how"]);
    expect(await getPublicPost(scheduled.slug, now)).toBeNull();
    // Goes live once its date passes.
    expect(await getPublicPost(scheduled.slug, new Date(Date.parse(later) + 1000))).not.toBeNull();

    const rows = await listBlogPostsAdmin(now);
    expect(rows.find((r) => r.id === scheduled.id)?.state).toBe("scheduled");
    expect(rows.find((r) => r.id === live.id)?.state).toBe("published");

    const home = await getBlogHome(1, now);
    expect(home.lead?.id).toBe(live.id);
    expect(home.items.some((c) => c.id === live.id)).toBe(false);
    expect((await getBlogTagPage("launch", 1, now))?.items.map((c) => c.id)).toEqual([live.id]);
    expect(await getBlogTagPage("no-such-tag", 1, now)).toBeNull();
    expect((await getBlogCategoryPage("stories", 1, now))?.items.some((c) => c.id === live.id)).toBe(true);
    expect((await getBlogAuthorPage("test-author", 1, now))?.total).toBeGreaterThan(0);

    const paths = (await blogIndexablePaths(now)).map((p) => p.path);
    expect(paths).toContain(`/blog/${live.slug}`);
    expect(paths).toContain("/blog/tag/launch");
    expect(paths).not.toContain(`/blog/${scheduled.slug}`);

    // Scroll depth: counted for live posts only.
    expect(await recordBlogDepth(live.id, 0, now)).toBe(true);
    expect(await recordBlogDepth(live.id, 0, now)).toBe(true);
    expect(await recordBlogDepth(live.id, 50, now)).toBe(true);
    expect(await recordBlogDepth(scheduled.id, 0, now)).toBe(false);
    const stats = (await repo.blog.stats.totals("0000-00-00")).get(live.id);
    expect(stats).toEqual({ views: 2, d25: 0, d50: 1, d75: 0, d100: 0 });

    // Unpublishing hides it again.
    await setBlogPostStatus(admin, live.id, "draft", now);
    expect(await getPublicPost(live.slug, now)).toBeNull();
  });

  it("won't remove an author or category that posts still use", async () => {
    expect((await err(deleteBlogAuthor(admin, author.id)))?.code).toBe("blog_author_in_use");
    expect((await err(deleteBlogCategory(admin, category.id)))?.code).toBe("blog_category_in_use");
  });
});
