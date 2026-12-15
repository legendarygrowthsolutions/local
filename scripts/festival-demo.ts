/**
 * Add the demo festival ("Winter Carnival") to the development database.
 *   npm run festival:demo
 *   npm run festival:winter                      (also switches an already-loaded carnival to how the event runs now: no tap cards)
 *   npm run festival:demo -- --apply-setup=card  (switches it to the tap-card setup instead)
 *   npm run festival:demo -- --first-day=today   (a rehearsal: Day 1 is today; use a separate DATABASE_URL)
 *
 * Safe on a database that already has data: applies pending migrations, then inserts only the demo
 * festival's rows that are missing (fixed ids), so running it again changes nothing. Never deletes
 * or resets anything. Refuses to run with NODE_ENV=production.
 */
import { createDb, databaseUrl } from "../src/db/client";
import { migrateToLatest } from "../src/db/migrate";
import { applyWinterCarnivalSetup, FESTIVAL_DEMO, seedFestivalDemo } from "../src/db/seed/festival-demo";

if (process.env.NODE_ENV === "production") {
  console.error("refusing to load the demo festival with NODE_ENV=production");
  process.exit(1);
}

async function main() {
  const url = databaseUrl();
  const db = createDb(url);
  try {
    const applied = await migrateToLatest(db);
    if (applied.length) console.log(`migrated: ${applied.join(", ")}`);
    // `--first-day=YYYY-MM-DD` (or `today`) puts the four days somewhere else: a rehearsal database whose Day 1 is
    // today, so gates and stalls can be tried before the real dates. Only affects rows being inserted.
    const arg = process.argv.find((x) => x.startsWith("--first-day="))?.split("=")[1];
    const firstDay = arg === "today" ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()) : arg;
    if (firstDay && !/^\d{4}-\d{2}-\d{2}$/.test(firstDay)) throw new Error("--first-day must be YYYY-MM-DD or today");
    const added = await seedFestivalDemo(db, { setup: "winter", firstDay });
    const total = Object.values(added).reduce((s, n) => s + n, 0);
    console.log(total ? `added: ${Object.entries(added).filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(", ")}` : "demo festival already loaded; nothing to add");
    // `--apply-setup`: also switch a carnival loaded earlier over to how the event runs now (no tap cards, QR entry,
    // a food billing counter). `--apply-setup=card` switches it to the tap-card setup instead. Only settings change.
    const apply = process.argv.find((x) => x === "--apply-setup" || x.startsWith("--apply-setup="));
    if (apply) {
      const changed = await applyWinterCarnivalSetup(db, apply.endsWith("=card") ? "card" : "winter");
      console.log(changed.length ? `setup applied:\n  - ${changed.join("\n  - ")}` : "setup already as the event runs; nothing to change");
    }
    console.log(`Winter Carnival: listing ${FESTIVAL_DEMO.listingId}, /nagpur/e/${FESTIVAL_DEMO.slug}, ${firstDay ? `4 days from ${firstDay} (rows already there keep their dates)` : "23-26 Dec 2026"}`);
    console.log(`sign in (dev login codes) as: manager ${FESTIVAL_DEMO.ownerPhone} · gate ${FESTIVAL_DEMO.staff.gate.phone} · desk ${FESTIVAL_DEMO.staff.desk.phone} · food stalls ${FESTIVAL_DEMO.staff.booth.phone} · food billing counter ${FESTIVAL_DEMO.staff.billing.phone}`);
  } finally {
    await db.destroy();
  }
  console.log(`festival demo ok (${url.replace(/\/\/[^@]*@/, "//***@")})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
