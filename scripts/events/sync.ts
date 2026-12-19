/**
 * Sync Nagpur events from BookMyShow, District, TicketWings and SortMyScene (rules in src/services/events-sync.ts).
 * The same sync runs from Superadmin → Event sync (/admin/events).
 *
 *   npm run events:sync -- --from 2026-12-06 --to 2027-01-31 --dry     plan only: what would be added, updated, merged, removed
 *   npm run events:sync -- --from 2026-12-06 --to 2027-01-31           write to the database (DATABASE_URL, default ./data/tonite.db)
 *   npm run events:sync -- --from … --to … --prune                     also remove imported events a source no longer lists
 *   … --only district,ticketwings                                      limit sources
 *   … --dir path/to/exports                                            where bookmyshow.json / sortmyscene.json are (default data/events)
 *
 * BookMyShow and SortMyScene come from browser exports: paste scripts/events/browser-export.js into a tab on each site and
 * move the downloaded file to data/events/. A missing file just skips that source.
 * Runs under `--conditions=react-server` (see package.json) so the app's server-only modules load.
 */
import "../load-env";
import { closeDb, rootDb } from "../../src/db/client";
import { EVENT_SOURCES, syncEvents, type EventSource } from "../../src/services/events-sync";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const YMD = /^\d{4}-\d{2}-\d{2}$/;
  const from = arg("from");
  const to = arg("to");
  const only = arg("only")?.split(",") as EventSource[] | undefined;
  if (!from || !to || !YMD.test(from) || !YMD.test(to) || from > to || only?.some((s) => !EVENT_SOURCES.includes(s))) {
    console.error(`Usage: npm run events:sync -- --from YYYY-MM-DD --to YYYY-MM-DD [--dry] [--prune] [--only ${EVENT_SOURCES.join(",")}] [--dir data/events]`);
    process.exitCode = 1;
    return;
  }
  const r = await syncEvents(rootDb(), { from, to, dry: process.argv.includes("--dry"), prune: process.argv.includes("--prune"), only, dir: arg("dir") });

  for (const s of r.sources) console.log(`${s.source.padEnd(12)} ${s.status === "ok" ? `${s.events} Nagpur events (${s.note})` : `${s.status}: ${s.note}`}`);
  if (r.duplicates.length)
    console.log(`\nDuplicates (${r.duplicates.length}):\n${r.duplicates.map((d) => `kept "${d.kept.title}" (${d.kept.url})\n  dropped "${d.dropped.title}" (${d.dropped.url})\n  because ${d.reason}`).join("\n")}`);
  if (r.added.length) console.log(`\nNew (${r.added.length}):\n${r.added.map((a) => `  ${a.start.slice(0, 16).replace("T", " ")}  ${a.source.padEnd(11)} ${a.title}  [${a.category}]`).join("\n")}`);
  if (r.updated.length) console.log(`\nUpdated (${r.updated.length}):\n${r.updated.map((u) => `  ${u.title}: ${u.changes.join(", ")}`).join("\n")}`);
  if (r.removed.length) console.log(`\nRemoved (${r.removed.length}):\n${r.removed.map((x) => `  ${x.title} (${x.why})`).join("\n")}`);
  if (r.multi.length) console.log(`\nOn several platforms (${r.multi.length}):\n${r.multi.map((m) => `  ${m.title}: ${m.platforms.join(", ")}`).join("\n")}`);
  for (const n of r.notes) console.log(`\n${n}`);
  console.log(`\n${r.dry ? "DRY RUN, nothing written. " : ""}${r.added.length} new, ${r.updated.length} updated, ${r.removed.length} removed, ${r.inRange} in range from sources. ${r.ms} ms.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
