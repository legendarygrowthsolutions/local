import type { Kysely } from "kysely";

/**
 * Custom team roles. An owner names a role and picks what it may do (`permissions`, a JSON array of
 * HostPermission), then gives it to team members.
 * - `host_roles`: one row per role, deleted with the host.
 * - `host_members.role_id`: the member's custom role. NULL = the built-in Manager role, so every
 *   existing manager keeps exactly what they had. Owners are always NULL.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Kysely<any>;

export async function up(db: Db) {
  await db.schema
    .createTable("host_roles")
    .addColumn("id", "varchar(255)", (c) => c.primaryKey())
    .addColumn("host_id", "varchar(255)", (c) => c.notNull())
    .addColumn("name", "varchar(255)", (c) => c.notNull())
    .addColumn("permissions", "text", (c) => c.notNull())
    .addColumn("created_at", "varchar(255)", (c) => c.notNull())
    .addForeignKeyConstraint("host_roles_host_id_fk", ["host_id"], "hosts", ["id"], (fk) => fk.onDelete("cascade"))
    .execute();
  await db.schema.createIndex("host_roles_host_idx").on("host_roles").column("host_id").execute();
  await db.schema.alterTable("host_members").addColumn("role_id", "varchar(255)").execute();
}

export async function down(db: Db) {
  await db.schema.alterTable("host_members").dropColumn("role_id").execute();
  await db.schema.dropTable("host_roles").execute();
}
