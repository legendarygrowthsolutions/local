/**
 * Load the KheloMore sports venues from src/db/seed/real/nagpur.json (made by `npm run crawl:build`) into an
 * existing database: their hosts, venues, courts and slot rules, plus any reference category or Nagpur area
 * they need that the database doesn't have yet.
 *
 *   npm run venues:import -- --dry     plan only
 *   npm run venues:import              write to the database (DATABASE_URL, default ./data/tonite.db)
 *
 * Idempotent: rows are keyed by the ids the build gives them (h_ngp_*, v_ngp_km*, r_ngp_km*, sr_r_ngp_km*).
 * New ones are inserted; existing venues, courts and slot rules are refreshed from the crawl. Hosts that already
 * exist are left alone (someone may have claimed and edited them). Nothing else in the database is touched.
 * Runs under `--conditions=react-server` (see package.json) so the app's server-only modules load.
 */
import { closeDb, rootDb } from "../../src/db/client";
import * as M from "../../src/db/mappers";
import { reference } from "../../src/db/seed/reference";
import { hostSlugFrom } from "../../src/lib/slug";
import nagpur from "../../src/db/seed/real/nagpur.json";
import { blendRatings, type Area, type Host, type RatingSummary, type Resource, type SlotRule, type Venue } from "../../src/contracts";

const dry = process.argv.includes("--dry");

async function main() {
  const db = rootDb();
  const venues = nagpur.venues as unknown as Venue[];
  const resources = nagpur.resources as unknown as Resource[];
  const rules = nagpur.slotRules as unknown as SlotRule[];
  const summaries = ((nagpur as { ratingSummaries?: unknown }).ratingSummaries ?? []) as RatingSummary[];
  const hostIds = new Set(venues.map((v) => v.hostId));
  const hosts = (nagpur.hosts as unknown as Host[]).filter((h) => hostIds.has(h.id));

  const ids = async (table: "categories" | "areas" | "hosts" | "venues" | "resources" | "slotRules") =>
    new Set((await db.selectFrom(table).select("id").execute()).map((r) => r.id));
  const [haveCats, haveAreas, haveHosts, haveVenues, haveRes, haveRules] = await Promise.all(
    (["categories", "areas", "hosts", "venues", "resources", "slotRules"] as const).map(ids),
  );

  const usedAreas = new Set(venues.map((v) => v.areaId));
  const newCats = reference.categories.filter((c) => !haveCats.has(c.id));
  const newAreas = (nagpur.areas as Area[]).filter((a) => usedAreas.has(a.id) && !haveAreas.has(a.id));
  const missingArea = [...usedAreas].filter((id) => !haveAreas.has(id) && !newAreas.some((a) => a.id === id));
  if (missingArea.length) throw new Error(`areas not in the database or nagpur.json: ${missingArea.join(", ")}`);

  // Host handles must be unique across the whole table.
  const usedSlugs = new Set((await db.selectFrom("hosts").select("slug").execute()).map((r) => r.slug));
  const newHosts = hosts
    .filter((h) => !haveHosts.has(h.id))
    .map((h) => {
      const base = hostSlugFrom(h.brandName);
      let slug = base;
      for (let i = 2; usedSlugs.has(slug); i++) slug = `${base.slice(0, 40 - String(i).length - 1)}-${i}`;
      usedSlugs.add(slug);
      return { ...h, slug };
    });

  const split = <T extends { id: string }>(rows: T[], have: Set<string>) => [rows.filter((r) => !have.has(r.id)), rows.filter((r) => have.has(r.id))] as const;
  const [venuesNew, venuesOld] = split(venues, haveVenues);
  const [resNew, resOld] = split(resources, haveRes);
  const [rulesNew, rulesOld] = split(rules, haveRules);

  console.log(`${dry ? "DRY RUN — nothing written.\n" : ""}categories: ${newCats.length} new${newCats.length ? ` (${newCats.map((c) => c.id).join(", ")})` : ""}`);
  console.log(`areas:      ${newAreas.length} new`);
  console.log(`hosts:      ${newHosts.length} new, ${hosts.length - newHosts.length} already there (left as is)`);
  console.log(`venues:     ${venuesNew.length} new, ${venuesOld.length} refreshed`);
  console.log(`courts:     ${resNew.length} new, ${resOld.length} refreshed`);
  console.log(`slot rules: ${rulesNew.length} new, ${rulesOld.length} refreshed`);
  console.log(`ratings:    ${summaries.length} KheloMore venue ratings refreshed`);
  if (dry) return;

  // Courts are numbered within their venue (the sort column).
  const sortOf = new Map<string, number>();
  for (const v of venues) resources.filter((r) => r.venueId === v.id).forEach((r, i) => sortOf.set(r.id, i));

  await db.transaction().execute(async (trx) => {
    for (const c of newCats) await trx.insertInto("categories").values(M.categoryToRow(c)).execute();
    for (const a of newAreas) await trx.insertInto("areas").values(M.areaToRow(a)).execute();
    for (const h of newHosts) await trx.insertInto("hosts").values(M.hostToRow(h)).execute();
    for (const v of venuesNew) await trx.insertInto("venues").values(M.venueToRow(v)).execute();
    for (const v of venuesOld) {
      const { id, ...row } = M.venueToRow(v);
      await trx.updateTable("venues").set(row).where("id", "=", id).execute();
    }
    for (const r of resNew) await trx.insertInto("resources").values(M.resourceToRow(r, sortOf.get(r.id) ?? 0)).execute();
    for (const r of resOld) {
      const { id, ...row } = M.resourceToRow(r, sortOf.get(r.id) ?? 0);
      await trx.updateTable("resources").set(row).where("id", "=", id).execute();
    }
    for (const r of rulesNew) await trx.insertInto("slotRules").values(M.ruleToRow(r)).execute();
    for (const r of rulesOld) {
      const { id, ...row } = M.ruleToRow(r);
      await trx.updateTable("slotRules").set(row).where("id", "=", id).execute();
    }
    // Each source's summary is replaced, then the venue's blended rating is rebuilt from all of its summaries
    // (internal reviews included, which this import never touches).
    for (const s of summaries) {
      const key = (q: any) => q.where("targetKind", "=", s.targetKind).where("targetId", "=", s.targetId).where("source", "=", s.source); // eslint-disable-line @typescript-eslint/no-explicit-any
      await key(trx.deleteFrom("ratingSummaries")).execute();
      await trx.insertInto("ratingSummaries").values(s).execute();
      const all = await trx.selectFrom("ratingSummaries").select(["source", "rating", "ratingCount"]).where("targetKind", "=", s.targetKind).where("targetId", "=", s.targetId).execute();
      const blend = blendRatings(all.map((r) => ({ source: r.source as RatingSummary["source"], rating: r.rating == null ? null : Number(r.rating), ratingCount: Number(r.ratingCount) })));
      await trx.updateTable("venues").set({ rating: blend.rating, ratingCount: blend.ratingCount }).where("id", "=", s.targetId).execute();
    }
  });
  console.log("done");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
