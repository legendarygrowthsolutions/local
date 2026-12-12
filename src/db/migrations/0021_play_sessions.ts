import type { Kysely } from "kysely";

/**
 * Open games ("play sessions"). A group is a city and a sport: it has no table of its own, it is
 * every live venue in that city offering that sport plus the sessions posted at them.
 *
 * - `play_sessions`: one game a player posted at a venue. `spots` is how many more players the host
 *   wants; `joined` counts the players who took one (the host is not counted). `total_cost` is the
 *   court's price for the game at the venue's rates when it was posted, in paise; null when the
 *   venue lists no rates.
 * - `play_session_players`: who joined. The host has no row here.
 *
 * `starts_at` / `ends_at` are UTC ISO strings (`…Z`), so they compare correctly as text.
 * Same portability rules as 0001.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;
const txt = "varchar(255)" as const;

export async function up(db: Db) {
  await db.schema
    .createTable("play_sessions")
    .addColumn("id", txt, (c) => c.primaryKey())
    .addColumn("city_id", txt, (c) => c.notNull())
    .addColumn("sport", txt, (c) => c.notNull()) // subcategory slug
    .addColumn("venue_id", txt, (c) => c.notNull())
    .addColumn("host_user_id", txt, (c) => c.notNull())
    .addColumn("starts_at", txt, (c) => c.notNull())
    .addColumn("ends_at", txt, (c) => c.notNull())
    .addColumn("spots", "integer", (c) => c.notNull())
    .addColumn("joined", "integer", (c) => c.notNull().defaultTo(0))
    .addColumn("total_cost", "integer")
    .addColumn("note", "text")
    .addColumn("status", txt, (c) => c.notNull().defaultTo("open")) // open | cancelled
    .addColumn("created_at", txt, (c) => c.notNull())
    .execute();
  await db.schema.createIndex("play_sessions_group_idx").on("play_sessions").columns(["city_id", "sport", "status", "ends_at"]).execute();
  await db.schema.createIndex("play_sessions_host_idx").on("play_sessions").column("host_user_id").execute();

  await db.schema
    .createTable("play_session_players")
    .addColumn("session_id", txt, (c) => c.notNull())
    .addColumn("user_id", txt, (c) => c.notNull())
    .addColumn("joined_at", txt, (c) => c.notNull())
    .addPrimaryKeyConstraint("play_session_players_pk", ["session_id", "user_id"])
    .execute();
  await db.schema.createIndex("play_session_players_user_idx").on("play_session_players").column("user_id").execute();
}

export async function down(db: Db) {
  await db.schema.dropTable("play_session_players").ifExists().execute();
  await db.schema.dropTable("play_sessions").ifExists().execute();
}
