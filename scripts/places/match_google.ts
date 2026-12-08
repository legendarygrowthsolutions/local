/**
 * Match a city's places to Google place ids (Places API (New)) and record Google's business status.
 *
 *   npm run places:match-google -- --city nagpur --dry-run     selection + estimated API calls, no calls, no writes
 *   npm run places:match-google -- --city nagpur --limit 50    check the 50 most overdue places
 *   npm run places:match-google -- --city nagpur --recheck     check every non-hidden place, however recent
 *
 * Needs GOOGLE_PLACES_API_KEY (server-only; never printed). Without it this prints the estimate and exits.
 * Due = not hidden and never checked or checked more than 30 days ago (GOOGLE_CHECK_MAX_AGE_DAYS). Per place: one Text Search with an
 * IDs-only mask (no charge) + one "Place Details Pro" call per candidate (default 3), or one Details call
 * for a place whose id we already have. Logic and write rules: src/services/places-google.ts.
 * Runs under `--conditions=react-server` (see package.json) so the app's server-only modules load.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { closeDb } from "../../src/db/client";
import { DEFAULT_CANDIDATES, runGoogleMatch, type PlaceMatchResult } from "../../src/services/places-google";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const fmt = (r: PlaceMatchResult) => {
  const c = r.candidates.map((x) => `${x.name ?? "?"} (${x.distanceM ?? "?"} m, ${x.names})`).join("; ");
  return `  ${r.slug}${c ? `  ← ${c}` : ""}${r.error ? `  [${r.error}]` : ""}`;
};

/**
 * Take GOOGLE_PLACES_API_KEY (only that: DATABASE_URL etc. stay as the shell has them, like the importer)
 * from .env.local or .env when the shell doesn't set it. Never printed.
 */
function loadGoogleKey() {
  if (process.env.GOOGLE_PLACES_API_KEY) return;
  for (const f of [".env.local", ".env"]) {
    const path = resolve(process.cwd(), f);
    if (!existsSync(path)) continue;
    const v = parseEnv(readFileSync(path, "utf8")).GOOGLE_PLACES_API_KEY;
    if (v) return void (process.env.GOOGLE_PLACES_API_KEY = v);
  }
}

async function main() {
  loadGoogleKey();
  const citySlug = arg("city") ?? "nagpur";
  const limitArg = arg("limit");
  const limit = limitArg ? Number(limitArg) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) throw new Error("--limit takes a whole number");
  const dryRun = process.argv.includes("--dry-run");
  const recheck = process.argv.includes("--recheck");
  const t0 = Date.now();

  // Plan first (no calls), then run.
  const plan = await runGoogleMatch({ citySlug, limit, recheck, dryRun: true });
  const e = plan.estimate;
  console.log(`${plan.city}: ${plan.selected} place(s) due for a Google check${recheck ? " (--recheck)" : ""}${limit !== undefined ? ` (--limit ${limit})` : ""}`);
  console.log(`Estimated API calls (worst case, ${DEFAULT_CANDIDATES} candidates per place):`);
  console.log(`  ${String(e.textSearch).padStart(6)}  Text Search Essentials (IDs Only) — no charge`);
  console.log(`  ${String(e.detailsMax).padStart(6)}  Place Details Pro — ≈ $${e.detailsUsdMax.toFixed(2)} at list price, before the 5,000 free calls/month`);
  if (dryRun) return console.log("\nDRY RUN — no API calls made, nothing written.");
  if (plan.skipped === "no_key") return console.log("\nGOOGLE_PLACES_API_KEY is not set — nothing done.");
  if (!plan.selected) return console.log("\nNothing to do.");

  const r = await runGoogleMatch({
    citySlug, limit, recheck,
    onResult: (x, i, n) => {
      if ((i + 1) % 25 === 0 || i + 1 === n) process.stdout.write(`  …${i + 1}/${n}\n`);
    },
  });
  const by = (o: PlaceMatchResult["outcome"]) => r.results.filter((x) => x.outcome === o);
  console.log(`\nMatched ${r.counts.matched} · closed ${r.counts.closed} · ambiguous ${r.counts.ambiguous} · not found ${r.counts.not_found} · errors ${r.counts.error}`);
  console.log(`API calls made: ${r.calls.search} Text Search (IDs only), ${r.calls.details} Place Details (Pro)`);
  const changes = r.results.filter((x) => x.statusChange);
  if (changes.length) {
    console.log(`\nStatus changes (${changes.length}):`);
    for (const x of changes) console.log(`  ${x.slug}: ${x.statusChange!.from} → ${x.statusChange!.to} (${x.businessStatus})`);
  }
  const closed = by("closed");
  if (closed.length) console.log(`\nPermanently closed on Google:\n${closed.map((x) => `  ${x.slug}${x.statusChange?.to === "hidden" ? "  → hidden" : ""}`).join("\n")}`);
  const amb = by("ambiguous");
  if (amb.length) console.log(`\nAmbiguous — check by hand (left unmatched):\n${amb.map(fmt).join("\n")}`);
  const nf = by("not_found");
  if (nf.length) console.log(`\nNot found on Google (left unmatched):\n${nf.map(fmt).join("\n")}`);
  const err = by("error");
  if (err.length) console.log(`\nErrors (nothing written; retried next run):\n${err.map(fmt).join("\n")}`);
  const sugg = r.results.filter((x) => x.typeSuggestion);
  if (sugg.length) {
    console.log(`\nType disagreements (our type kept; change by hand if Google is right):`);
    for (const x of sugg) {
      const s = x.typeSuggestion!;
      console.log(`  ${x.slug}: ours ${s.ours}, Google ${s.google}${s.suggested ? ` → maybe ${s.suggested}` : ""}`);
    }
  }
  console.log(`\nDone in ${Math.round((Date.now() - t0) / 1000)} s.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
