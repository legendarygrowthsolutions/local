import type { Kysely } from "kysely";

/**
 * Claims: a signed-in person asks to take over an unclaimed brand (a host created from imported place
 * data). Proof is an OTP sent to one of the brand's listed numbers, or uploaded documents an admin
 * reviews. See `src/services/claims.ts` for the state machine.
 *
 * Same portability rules as 0001 (ISO text times, JSON in text, varchar(255) keys, table-level FKs).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("place_claims")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("host_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("place_claims_host_id_fk", ["host_id"], "hosts", ["id"])
    .addColumn("user_id", txt, (c) => c.notNull())
    .addForeignKeyConstraint("place_claims_user_id_fk", ["user_id"], "users", ["id"])
    .addColumn("place_id", txt) // the location the person picked (no FK: a place can move brands)
    .addColumn("method", txt, (c) => c.notNull()) // otp | documents
    .addColumn("phone_used", txt) // E.164 listed number the OTP went to (otp only)
    .addColumn("status", txt, (c) => c.notNull()) // pending | verified | approved | rejected
    .addColumn("message", "text") // the claimant's note to the reviewer
    .addColumn("notes", "text") // why it went to review / the admin's decision note
    .addColumn("documents", "text", (c) => c.notNull()) // JSON [{ kind, fileName, mediaId }]
    .addColumn("created_at", txt, (c) => c.notNull())
    .addColumn("updated_at", txt, (c) => c.notNull())
    .addColumn("decided_at", txt)
    .addColumn("decided_by", txt) // admin user id, or "system" for auto-approval
    .execute();
  await db.schema.createIndex("place_claims_host_idx").on("place_claims").columns(["host_id", "status"]).execute();
  await db.schema.createIndex("place_claims_user_idx").on("place_claims").column("user_id").execute();
  await db.schema.createIndex("place_claims_status_idx").on("place_claims").column("status").execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("place_claims").ifExists().execute();
}
