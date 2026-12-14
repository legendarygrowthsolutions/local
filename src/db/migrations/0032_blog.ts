import type { Kysely } from "kysely";

/**
 * Blog: posts written in MDX by superadmins, with authors, categories and tags.
 * - `blog_posts.body` is MDX source, compiled on the server at request time (lib/blog/mdx.ts). It is
 *   validated on save, so a stored post always compiles.
 * - A post shows publicly when `status = 'published'` and `published_at` has passed, so a future
 *   `published_at` schedules it.
 * - `blog_post_tags` holds one row per tag on a post (`tag` is the label as written, `tag_slug` the URL form).
 * - `blog_post_stats` counts, per post and day, page views and how many readers scrolled past 25 / 50 /
 *   75 / 100% of the article.
 * Same portability rules as 0001 (ISO text times, JSON in text, varchar(255) keys, table-level FKs).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("blog_authors")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("slug", txt, (c) => c.notNull().unique())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("role", txt) // "Editor", "Food writer"…
    .addColumn("bio", "text", (c) => c.notNull())
    .addColumn("avatar_media_id", txt)
    .addColumn("links", "text", (c) => c.notNull()) // JSON { website?, instagram?, x?, linkedin? }
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .execute();

  await db.schema
    .createTable("blog_categories")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("slug", txt, (c) => c.notNull().unique())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("description", "text")
    .addColumn("sort", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();

  await db.schema
    .createTable("blog_posts")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("slug", txt, (c) => c.notNull().unique())
    .addColumn("title", txt, (c) => c.notNull())
    .addColumn("excerpt", "text", (c) => c.notNull())
    .addColumn("body", "text", (c) => c.notNull())
    .addColumn("cover_media_id", txt)
    .addColumn("cover_alt", txt)
    .addColumn("author_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("blog_posts_author_fk", ["author_id"], "blog_authors", ["id"])
    .addColumn("category_id", txt)
    .addForeignKeyConstraint("blog_posts_category_fk", ["category_id"], "blog_categories", ["id"])
    .addColumn("featured", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("seo_title", txt)
    .addColumn("seo_description", "text")
    .addColumn("status", txt, (c) => c.notNull().defaultTo("draft")) // draft | published
    .addColumn("published_at", txt)
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("blog_posts_status_idx").on("blog_posts").columns(["status", "published_at"]).execute();
  await db.schema.createIndex("blog_posts_author_idx").on("blog_posts").column("author_id").execute();
  await db.schema.createIndex("blog_posts_category_idx").on("blog_posts").column("category_id").execute();

  await db.schema
    .createTable("blog_post_tags")
    .addColumn("post_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("blog_post_tags_post_fk", ["post_id"], "blog_posts", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("tag", txt, (c) => c.notNull())
    .addColumn("tag_slug", txt, (c) => c.notNull())
    .addColumn("position", "integer", (c) => c.notNull())
    .addPrimaryKeyConstraint("blog_post_tags_pk", ["post_id", "tag_slug"])
    .execute();
  await db.schema.createIndex("blog_post_tags_slug_idx").on("blog_post_tags").column("tag_slug").execute();

  await db.schema
    .createTable("blog_post_stats")
    .addColumn("post_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("blog_post_stats_post_fk", ["post_id"], "blog_posts", ["id"], (cb) => cb.onDelete("cascade"))
    .addColumn("day", txt, (c) => c.notNull()) // YYYY-MM-DD (IST)
    .addColumn("views", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("d25", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("d50", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("d75", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("d100", "integer", (c) => c.notNull().defaultTo(0))
    .addPrimaryKeyConstraint("blog_post_stats_pk", ["post_id", "day"])
    .execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("blog_post_stats").ifExists().execute();
  await db.schema.dropTable("blog_post_tags").ifExists().execute();
  await db.schema.dropTable("blog_posts").ifExists().execute();
  await db.schema.dropTable("blog_categories").ifExists().execute();
  await db.schema.dropTable("blog_authors").ifExists().execute();
}
