import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeDb, rootDb } from "@/db/client";
import { migrateToLatest, migrations } from "@/db/migrate";
import { seedDemo } from "@/db/seed";

const dir = mkdtempSync(join(tmpdir(), "tonite-festival-mig-"));
process.env.DATABASE_URL ??= "file:" + join(dir, "festival.db");
process.env.OTP_PROVIDER ??= "dev";

const NEW_TABLES = ["entitlements", "redemptions", "booths", "boothItems", "eventStaff", "walletCards", "walletBalances", "walletLedger", "opsRequests", "opsEvents"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: Kysely<any>;
const migrator = () => new Migrator({ db, provider: { getMigrations: async () => migrations } });
const tableNames = async () => (await db.introspection.getTables()).map((t) => t.name);
const columns = async (table: string) => (await db.introspection.getTables()).find((t) => t.name === table)!.columns.map((c) => c.name);

beforeAll(async () => {
  db = rootDb();
  await migrateToLatest(db);
  await seedDemo(db);
}, 60_000);

afterAll(async () => {
  await closeDb();
});

describe("migration 0017 festival", () => {
  it("existing listings and tickets become ordinary ones", async () => {
    const l = await db.selectFrom("listings").select(["festival", "opsVersion"]).limit(1).executeTakeFirstOrThrow();
    expect(l.festival).toBeNull();
    expect(Number(l.opsVersion)).toBe(0);
    // A row written without the new columns (as code before this migration did) gets the defaults.
    const some = await db.selectFrom("ticketTypes").select("listingId").limit(1).executeTakeFirstOrThrow();
    await db.insertInto("ticketTypes").values({ id: "t_pre_0017", listingId: some.listingId, sessionId: null, name: "Old", description: "", price: 10000, qty: 5, sold: 0, perOrderMax: 2, isPass: 0, sort: 99 }).execute();
    const t = await db.selectFrom("ticketTypes").selectAll().where("id", "=", "t_pre_0017").executeTakeFirstOrThrow();
    expect(t).toMatchObject({ kind: "standard", channel: "both", itemKey: null, counterPrice: null, includes: null });
  });

  it("creates the festival tables", async () => {
    const names = await tableNames();
    for (const t of ["entitlements", "redemptions", "booths", "booth_items", "event_staff", "wallet_cards", "wallet_balances", "wallet_ledger", "ops_requests", "ops_events"]) expect(names).toContain(t);
  });

  it("down() removes everything it added and keeps the data; up() applies again", async () => {
    const before = Number((await db.selectFrom("ticketTypes").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
    const down = await migrator().migrateTo("0016_host_contact");
    expect(down.error).toBeUndefined();
    const names = await tableNames();
    for (const t of ["entitlements", "redemptions", "booths", "booth_items", "event_staff", "wallet_cards", "wallet_balances", "wallet_ledger", "ops_requests", "ops_events"]) expect(names).not.toContain(t);
    expect(await columns("ticket_types")).not.toEqual(expect.arrayContaining(["kind"]));
    for (const c of ["kind", "item_key", "counter_price", "channel", "includes"]) expect(await columns("ticket_types")).not.toContain(c);
    for (const c of ["festival", "ops_version"]) expect(await columns("listings")).not.toContain(c);
    expect(Number((await db.selectFrom("ticketTypes").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n)).toBe(before);

    // Everything after 0017 comes back with it (0018 adds GST to booths and the ledger).
    expect(await migrateToLatest(db)).toEqual(["0017_festival", "0018_booth_gst", "0019_booth_vendor", "0020_listing_offers", "0021_play_sessions", "0022_discounts", "0023_booth_kot", "0024_listing_terms", "0025_otp_delivery", "0026_team_roles", "0027_ticket_gst", "0028_booking_gst", "0029_user_notifications", "0030_broadcasts", "0031_club_members", "0032_blog", "0033_place_editorial", "0034_host_gateway_accounts", "0035_listing_password", "0036_booth_counters", "0037_food_bills", "0038_ticket_featured", "0039_ticket_section", "0040_booking_import", "0041_sold_here", "0042_guest_lists", "0043_split_payments", "0044_gst_included", "0045_listing_whatsapp"]);
    expect(await columns("booths")).toEqual(expect.arrayContaining(["gst_rate", "gst_inclusive"]));
    expect(await columns("wallet_ledger")).toContain("tax");
    expect(await columns("ticket_types")).toEqual(expect.arrayContaining(["kind", "item_key", "counter_price", "channel", "includes"]));
    for (const t of NEW_TABLES) expect(Number((await db.selectFrom(t).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n)).toBe(0);
  });
});
