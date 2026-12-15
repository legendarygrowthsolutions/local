import type { Kysely } from "kysely";

/**
 * The central food billing counter: one order across every food stall, paid in money (no tap card).
 *
 * - `food_bills`: one row per bill. `bill_no` is the counter booth's running number (`booths.last_order_no`).
 *   `phone` / `booking_id` name the guest when a member discount was looked up. `manual` (JSON) is a discount
 *   typed by hand. A cancelled bill keeps its row: `refunded_at` / `refund_note` / `refunded_by` / `refund_day`.
 * - `food_bill_parts`: one row per stall on the bill, with that stall's lines (JSON), its share of the
 *   discount (JSON AppliedDiscount), its GST as charged (JSON) and its own order number. `refunded` mirrors the bill.
 *
 * Same portability rules as 0001 (paise, 0/1 booleans, ISO text times, JSON in text). No foreign keys.
 * A new booth type (`billing`) and two staff permissions (`bill`, `discount`) are plain values in
 * existing text / JSON columns, so they need no schema change.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("food_bills")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("bill_no", "integer", (c) => c.notNull())
    .addColumn("booth_id", txt, (c) => c.notNull())
    .addColumn("operator_id", txt, (c) => c.notNull())
    .addColumn("phone", txt)
    .addColumn("guest_name", txt)
    .addColumn("booking_id", txt)
    .addColumn("method", txt, (c) => c.notNull()) // cash | upi | card
    .addColumn("listed", "integer", (c) => c.notNull())
    .addColumn("discount", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("manual", "text")
    .addColumn("total", "integer", (c) => c.notNull())
    .addColumn("note", txt)
    .addColumn("day", txt, (c) => c.notNull()) // IST YYYY-MM-DD
    .addColumn("request_id", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("refunded_at", txt)
    .addColumn("refund_note", txt)
    .addColumn("refunded_by", txt)
    .addColumn("refund_day", txt)
    .execute();
  await db.schema.createIndex("food_bills_listing_idx").on("food_bills").columns(["listing_id", "day"]).execute();
  await db.schema.createIndex("food_bills_booth_idx").on("food_bills").columns(["booth_id", "created_at"]).execute();

  await db.schema
    .createTable("food_bill_parts")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("bill_id", txt, (c) => c.notNull())
    .addColumn("listing_id", txt, (c) => c.notNull())
    .addColumn("booth_id", txt, (c) => c.notNull())
    .addColumn("booth_name", txt, (c) => c.notNull())
    .addColumn("order_no", "integer", (c) => c.notNull())
    .addColumn("items", "text", (c) => c.notNull())
    .addColumn("listed", "integer", (c) => c.notNull())
    .addColumn("discount", "text")
    .addColumn("tax", "text")
    .addColumn("total", "integer", (c) => c.notNull())
    .addColumn("day", txt, (c) => c.notNull())
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("refunded", "integer", (c) => c.notNull().defaultTo(0))
    .execute();
  await db.schema.createIndex("food_bill_parts_bill_idx").on("food_bill_parts").column("bill_id").execute();
  await db.schema.createIndex("food_bill_parts_booth_idx").on("food_bill_parts").columns(["booth_id", "created_at"]).execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("food_bill_parts").execute();
  await db.schema.dropTable("food_bills").execute();
}
