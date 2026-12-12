/**
 * Add the demo festival ("Winter Carnival") to the development database.
 *   npm run festival:demo
 *
 * Safe on a database that already has data: applies pending migrations, then inserts only the demo
 * festival's rows that are missing (fixed ids), so running it again changes nothing. Never deletes
 * or resets anything. Refuses to run with NODE_ENV=production.
 */
import { createDb, databaseUrl } from "../src/db/client";
import { migrateToLatest } from "../src/db/migrate";
import { FESTIVAL_DEMO, seedFestivalDemo } from "../src/db/seed/festival-demo";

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
    const added = await seedFestivalDemo(db);
    const total = Object.values(added).reduce((s, n) => s + n, 0);
    console.log(total ? `added: ${Object.entries(added).filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(", ")}` : "demo festival already loaded; nothing to add");
    console.log(`Winter Carnival: listing ${FESTIVAL_DEMO.listingId}, /nagpur/e/${FESTIVAL_DEMO.slug}, 23-26 Dec 2026`);
    console.log(`sign in (dev login codes) as: manager ${FESTIVAL_DEMO.ownerPhone} · gate ${FESTIVAL_DEMO.staff.gate.phone} · desk ${FESTIVAL_DEMO.staff.desk.phone} · food & activities ${FESTIVAL_DEMO.staff.booth.phone}`);
  } finally {
    await db.destroy();
  }
  console.log(`festival demo ok (${url.replace(/\/\/[^@]*@/, "//***@")})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
