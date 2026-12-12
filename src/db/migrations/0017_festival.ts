import type { Kysely } from "kysely";

/**
 * Multi-day events ("festivals"): per-day entry, add-ons and passes, what each confirmed booking
 * entitles its holder to, tap-card wallets, booths with menus, event staff and the staff portal's
 * idempotency log. Shapes are in src/contracts/festival.ts. Additive only: a listing without
 * `festival` and tickets of kind `standard` behave exactly as before.
 *
 * - `listings.festival`: the event's setup (JSON FestivalConfig); null = an ordinary listing.
 *   `listings.ops_version`: bumped whenever a price or option staff devices show changes.
 * - `ticket_types.kind / item_key / counter_price / channel / includes`: entry, add-on or pass; the
 *   thing it is across days; the counter price (paise); where it sells; what a pass bundles (JSON).
 * - `entitlements`: what a confirmed booking lets its holder do; `used` never exceeds `qty`
 *   (one conditional UPDATE). Ids are derived from the booking line, so creating them twice is a no-op.
 * - `redemptions`: each use of an entitlement (admitted, loaded onto a card, used from the QR).
 * - `booths`, `booth_items`, `event_staff`: where things happen, what F&B booths sell, who works them.
 * - `wallet_cards`, `wallet_balances`, `wallet_ledger`: tap cards, one balance per purse, and one
 *   immutable row per change. UNITS: `balance`, `amount` and `balance_after` are paise when
 *   `purse = 'cash'` and whole credits for item purses (`item:<key>[@<session>]`); `collected` is
 *   always paise.
 * - `ops_requests`: `(listing_id, key) -> result`, written in the same transaction as the work, so a
 *   retried staff request returns the stored result. `request_id` on ledger / redemption rows is
 *   that key; several rows can share one, so it is indexed but not unique.
 * - `ops_events`: things that aren't money or admission (card issued / blocked / replaced, setup changes).
 *
 * Same portability rules as 0001 (paise, 0/1 booleans, ISO text times, JSON in text). No foreign
 * keys: rows are only ever written by the festival services, which check the ids.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

const TICKET_COLS = ["includes", "channel", "counter_price", "item_key", "kind"] as const;
const TABLES = ["ops_events", "ops_requests", "wallet_ledger", "wallet_balances", "wallet_cards", "event_staff", "booth_items", "booths", "redemptions", "entitlements"] as const;

export async function up(db: Db) {
  // SQLite takes one column per ALTER TABLE.
  await db.schema.alterTable("listings").addColumn("festival", "text").execute();
  await db.schema.alterTable("listings").addColumn("ops_version", "integer", (c) => c.notNull().defaultTo(0)).execute();

  await db.schema.alterTable("ticket_types").addColumn("kind", txt, (c) => c.notNull().defaultTo("standard")).execute(); // standard | entry | addon | pass
  await db.schema.alterTable("ticket_types").addColumn("item_key", txt).execute();
  await db.schema.alterTable("ticket_types").addColumn("counter_price", "integer").execute(); // paise; null = same as price
  await db.schema.alterTable("ticket_types").addColumn("channel", txt, (c) => c.notNull().defaultTo("both")).execute(); // both | online | counter
  await db.schema.alterTable("ticket_types").addColumn("includes", "text").execute(); // JSON PassIncludes

  await db.schema
    .createTable("entitlements")
    .addColumn("id", txt, (c) => c.primaryKey()) // ent_<booking>_<line>[_<session> | _c_<itemKey>]
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("booking_id", txt, (c) => c.notNull())
    .addColumn("user_id", txt, (c) => c.notNull())
    .addColumn("kind", txt, (c) => c.notNull()) // entry | addon
    .addColumn("item_key", txt, (c) => c.notNull())
    .addColumn("label", txt, (c) => c.notNull())
    .addColumn("session_id", txt) // null = any day (pass credits)
    .addColumn("qty", "integer", (c) => c.notNull())
    .addColumn("used", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("source", txt, (c) => c.notNull()) // ticket | pass
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("entitlements_booking_idx").on("entitlements").column("booking_id").execute();
  await db.schema.createIndex("entitlements_user_listing_idx").on("entitlements").columns(["user_id", "listing_id"]).execute();
  await db.schema.createIndex("entitlements_listing_idx").on("entitlements").columns(["listing_id", "session_id"]).execute();

  await db.schema
    .createTable("redemptions")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("entitlement_id", txt, (c) => c.notNull())
    .addColumn("booking_id", txt, (c) => c.notNull())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("kind", txt, (c) => c.notNull()) // admit | load_card | use
    .addColumn("qty", "integer", (c) => c.notNull())
    .addColumn("booth_id", txt)
    .addColumn("operator_id", txt, (c) => c.notNull())
    .addColumn("card_id", txt)
    .addColumn("day", txt, (c) => c.notNull()) // IST YYYY-MM-DD
    .addColumn("request_id", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("redemptions_listing_day_idx").on("redemptions").columns(["listing_id", "day"]).execute();
  await db.schema.createIndex("redemptions_entitlement_idx").on("redemptions").column("entitlement_id").execute();
  await db.schema.createIndex("redemptions_booking_idx").on("redemptions").column("booking_id").execute();
  await db.schema.createIndex("redemptions_card_idx").on("redemptions").column("card_id").execute();
  await db.schema.createIndex("redemptions_request_idx").on("redemptions").column("request_id").execute();

  await db.schema
    .createTable("booths")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("type", txt, (c) => c.notNull()) // gate | desk | topup | fnb | activity
    .addColumn("item_key", txt) // activity booths: the credit it takes
    .addColumn("allow_custom_amount", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("active", "integer", (c) => c.notNull().defaultTo(1))
    .addColumn("sort", "integer", (c) => c.notNull().defaultTo(0))
    .execute();
  await db.schema.createIndex("booths_listing_idx").on("booths").columns(["listing_id", "sort"]).execute();

  await db.schema
    .createTable("booth_items")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("booth_id", txt, (c) => c.notNull())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("name", txt, (c) => c.notNull())
    .addColumn("price", "integer", (c) => c.notNull()) // paise
    .addColumn("active", "integer", (c) => c.notNull().defaultTo(1))
    .addColumn("sort", "integer", (c) => c.notNull().defaultTo(0))
    .execute();
  await db.schema.createIndex("booth_items_booth_idx").on("booth_items").columns(["booth_id", "sort"]).execute();
  await db.schema.createIndex("booth_items_listing_idx").on("booth_items").column("listing_id").execute();

  await db.schema
    .createTable("event_staff")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("phone", txt, (c) => c.notNull()) // 10-digit mobile
    .addColumn("user_id", txt) // bound the first time they open the portal
    .addColumn("name", txt)
    .addColumn("booth_ids", "text") // JSON string[]; null = every booth
    .addColumn("permissions", "text", (c) => c.notNull()) // JSON OpsPermission[]
    .addColumn("status", txt, (c) => c.notNull()) // active | removed
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  // One row per person per event: removing and re-adding someone updates their row.
  await db.schema.createIndex("event_staff_listing_phone_uq").unique().on("event_staff").columns(["listing_id", "phone"]).execute();
  await db.schema.createIndex("event_staff_phone_idx").on("event_staff").column("phone").execute();
  await db.schema.createIndex("event_staff_user_idx").on("event_staff").column("user_id").execute();

  await db.schema
    .createTable("wallet_cards")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("uid", txt, (c) => c.notNull()) // normalised reader output
    .addColumn("user_id", txt)
    .addColumn("booking_id", txt)
    .addColumn("holder_name", txt)
    .addColumn("holder_phone", txt)
    .addColumn("status", txt, (c) => c.notNull()) // active | blocked | replaced
    .addColumn("issued_by", txt, (c) => c.notNull())
    .addColumn("issued_booth_id", txt)
    .addColumn("issued_at", txt, (c) => c.notNull())
    .addColumn("replaced_by_id", txt)
    .execute();
  // A physical card is one wallet per event; two desks issuing the same card can't both succeed.
  await db.schema.createIndex("wallet_cards_listing_uid_uq").unique().on("wallet_cards").columns(["listing_id", "uid"]).execute();
  await db.schema.createIndex("wallet_cards_user_idx").on("wallet_cards").columns(["user_id", "listing_id"]).execute();
  await db.schema.createIndex("wallet_cards_booking_idx").on("wallet_cards").column("booking_id").execute();

  await db.schema
    .createTable("wallet_balances")
    .addColumn("card_id", txt, (c) => c.notNull())
    .addColumn("purse", txt, (c) => c.notNull()) // cash | item:<itemKey>[@<sessionId>]
    .addColumn("balance", "integer", (c) => c.notNull().defaultTo(0)) // paise for cash, units otherwise
    .addPrimaryKeyConstraint("wallet_balances_pk", ["card_id", "purse"])
    .execute();

  await db.schema
    .createTable("wallet_ledger")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("card_id", txt, (c) => c.notNull())
    .addColumn("purse", txt, (c) => c.notNull())
    .addColumn("type", txt, (c) => c.notNull())
    .addColumn("amount", "integer", (c) => c.notNull()) // signed; paise for cash, units otherwise
    .addColumn("balance_after", "integer", (c) => c.notNull())
    .addColumn("collected", "integer", (c) => c.notNull().defaultTo(0)) // paise, always
    .addColumn("method", txt)
    .addColumn("booth_id", txt)
    .addColumn("operator_id", txt, (c) => c.notNull())
    .addColumn("note", "text")
    .addColumn("items", "text") // JSON LedgerLine[] (unit prices in rupees)
    .addColumn("ref_id", txt)
    .addColumn("booking_id", txt)
    .addColumn("day", txt, (c) => c.notNull()) // IST YYYY-MM-DD
    .addColumn("request_id", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("wallet_ledger_card_idx").on("wallet_ledger").columns(["card_id", "created_at"]).execute();
  await db.schema.createIndex("wallet_ledger_listing_day_idx").on("wallet_ledger").columns(["listing_id", "day"]).execute();
  await db.schema.createIndex("wallet_ledger_listing_at_idx").on("wallet_ledger").columns(["listing_id", "created_at"]).execute();
  await db.schema.createIndex("wallet_ledger_booth_idx").on("wallet_ledger").column("booth_id").execute();
  await db.schema.createIndex("wallet_ledger_operator_idx").on("wallet_ledger").column("operator_id").execute();
  await db.schema.createIndex("wallet_ledger_booking_idx").on("wallet_ledger").column("booking_id").execute();
  await db.schema.createIndex("wallet_ledger_ref_idx").on("wallet_ledger").column("ref_id").execute();
  await db.schema.createIndex("wallet_ledger_request_idx").on("wallet_ledger").column("request_id").execute();

  await db.schema
    .createTable("ops_requests")
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("key", txt, (c) => c.notNull()) // the device's idempotency key
    .addColumn("kind", txt, (c) => c.notNull())
    .addColumn("result", "text") // JSON
    .addColumn("operator_id", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addPrimaryKeyConstraint("ops_requests_pk", ["listing_id", "key"])
    .execute();

  await db.schema
    .createTable("ops_events")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("kind", txt, (c) => c.notNull())
    .addColumn("booth_id", txt)
    .addColumn("operator_id", txt, (c) => c.notNull())
    .addColumn("card_id", txt)
    .addColumn("booking_id", txt)
    .addColumn("data", "text") // JSON
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("ops_events_listing_idx").on("ops_events").columns(["listing_id", "created_at"]).execute();
  await db.schema.createIndex("ops_events_card_idx").on("ops_events").column("card_id").execute();
  await db.schema.createIndex("ops_events_booking_idx").on("ops_events").column("booking_id").execute();
}

export async function down(db: Db) {
  // Dropping a table drops its indexes; none of the added listing / ticket columns is indexed.
  for (const t of TABLES) await db.schema.dropTable(t).ifExists().execute();
  for (const c of TICKET_COLS) await db.schema.alterTable("ticket_types").dropColumn(c).execute();
  await db.schema.alterTable("listings").dropColumn("ops_version").execute();
  await db.schema.alterTable("listings").dropColumn("festival").execute();
}
