/**
 * KheloMore (khelomore.com) → src/db/seed/real/raw/khelomore.json: Nagpur sports venues, their courts and a
 * weekday + weekend slot grid (for real hourly prices), plus Nagpur tournaments.
 *
 *   npm run crawl:khelomore
 *
 * A thin wrapper around the shared crawler in src/services/importers/khelomore/client.ts, the same code
 * Superadmin → Imports runs in the background. The file has the same shape the old .mjs wrote
 * (source, crawledAt, sampleDates, venues, events); requests that failed after retries are printed.
 * Takes a few minutes (~60 venues × courts × 2 slot calls + a scan of KheloMore's event lists).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crawlCity } from "../../src/services/importers/khelomore/client";

const NAGPUR = { slug: "nagpur", name: "Nagpur", lat: 21.1458, lng: 79.0882 };
const RAW_DIR = join(__dirname, "../../src/db/seed/real/raw");

async function main() {
  let lastStep = "";
  const snap = await crawlCity({
    city: NAGPUR,
    onProgress: (p) => {
      if (p.step !== lastStep || p.done % 10 === 0) console.log(`${p.step} ${p.done}${p.total ? `/${p.total}` : ""}`);
      lastStep = p.step;
    },
  });
  const { failures = [], ...raw } = snap;
  console.log(`${snap.venues.length} Nagpur venues, ${snap.events.length} Nagpur events`);
  for (const f of failures) console.warn(`failed (${f.step}${f.venueId ? `, venue ${f.venueId}` : ""}): ${f.error}`);
  mkdirSync(RAW_DIR, { recursive: true });
  const file = join(RAW_DIR, "khelomore.json");
  writeFileSync(file, JSON.stringify(raw, null, 1) + "\n");
  console.log(`wrote ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
