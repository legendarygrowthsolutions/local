/**
 * Import Foursquare OS Places (Apache 2.0) for one city as unclaimed brands + unverified places.
 *
 *   npm run places:import -- --city nagpur --dry-run      plan only: counts by type, multi-location brands, rejects
 *   npm run places:import -- --city nagpur                write to the database (DATABASE_URL, default ./data/tonite.db)
 *   npm run places:import -- --city nagpur --file other.csv
 *
 * Reads data/places/<city>-fsq.csv by default (made by scripts/places/fsq_nagpur.py). Idempotent on
 * fsq_place_id: re-running updates, never duplicates. Run `npm run db:migrate` first.
 * Runs under `--conditions=react-server` (see package.json) so the app's server-only modules load.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { closeDb } from "../../src/db/client";
import { importFsqPlaces } from "../../src/services/places-import";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const citySlug = arg("city") ?? "nagpur";
  const dryRun = process.argv.includes("--dry-run");
  const file = resolve(process.cwd(), arg("file") ?? `data/places/${citySlug}-fsq.csv`);
  const t0 = Date.now();
  const r = await importFsqPlaces({ csv: readFileSync(file, "utf8"), citySlug, dryRun });

  const table = (o: Record<string, number | undefined>) =>
    Object.entries(o)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`)
      .join("\n");
  console.log(`${dryRun ? "DRY RUN — nothing written. " : ""}${r.city}: ${r.rows} rows, ${r.accepted} accepted`);
  console.log(`\nRejected, by first failing check:\n${table(r.rejects)}`);
  console.log(`\nAccepted, by place type:\n${table(r.byType)}`);
  console.log(`\nPlaces: ${r.places.created} new, ${r.places.updated} updated, ${r.places.unchanged} unchanged`);
  console.log(`Brands: ${r.brands.created} new (unclaimed), ${r.brands.reused} reused`);
  console.log(`\nBrands with more than one location (${r.multiLocation.length}):`);
  for (const m of r.multiLocation) console.log(`  ${String(m.places).padStart(3)}  ${m.brand}  /b/${m.slug}${m.existing ? "  (existing brand)" : ""}`);
  if (r.claimedMatches.length) {
    console.log(`\nAttached to existing CLAIMED hosts by name — check these (they're indexable at once):`);
    for (const m of r.claimedMatches) console.log(`  ${m.brand} /b/${m.slug}: ${m.places.join(", ")}`);
  }
  if (r.nowRejected.length) {
    console.log(`\nImported earlier, now rejected by the filter (left unchanged; hide them by hand if needed):`);
    for (const m of r.nowRejected) console.log(`  ${m.slug}  (${m.reason})`);
  }
  console.log(`\nPlace data: Foursquare Open Source Places, Apache 2.0. Done in ${Date.now() - t0} ms.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
