import "server-only";
import { db } from "@/db/client";
import { idLikePattern, idVariants, urlId } from "./url-id";

/** Tables whose ids appear in page addresses. */
export type IdTable = "listings" | "venues" | "bookings" | "blogPosts" | "guides" | "importRuns";

/**
 * The stored id for an id taken from a page address (`l-winter-carnival` → `l_winter_carnival`). Looks in `tables`
 * in order and answers only when exactly one row fits; otherwise returns what it was given, so the page's own
 * "not found" handling runs. An address that already holds the stored id is answered without searching.
 */
export async function realId(fromUrl: string, tables: IdTable[]): Promise<string> {
  const want = urlId(fromUrl);
  const variants = idVariants(fromUrl);
  if (variants && !variants.length) return fromUrl;
  const pattern = idLikePattern(fromUrl);
  for (const table of tables) {
    const q = db().selectFrom(table).select("id");
    const rows = variants ? await q.where("id", "in", variants).execute() : await q.where("id", "like", pattern!).execute();
    const ids = rows.map((r) => r.id).filter((id) => urlId(id) === want);
    if (ids.includes(fromUrl)) return fromUrl;
    if (ids.length === 1) return ids[0];
  }
  return fromUrl;
}
