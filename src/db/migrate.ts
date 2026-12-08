import { Migrator, type Migration } from "kysely/migration";
import type { Kysely } from "kysely";
import * as m0001 from "./migrations/0001_init";
import * as m0002 from "./migrations/0002_coupons_payouts";
import * as m0003 from "./migrations/0003_member_scope";
import * as m0004 from "./migrations/0004_host_slugs";
import * as m0005 from "./migrations/0005_operations";
import * as m0006 from "./migrations/0006_guides";
import * as m0007 from "./migrations/0007_places";
import * as m0008 from "./migrations/0008_google_place_cache";
import * as m0009 from "./migrations/0009_place_claims";
import * as m0010 from "./migrations/0010_content_updated_at";
import * as m0011 from "./migrations/0011_reviews";
import * as m0012 from "./migrations/0012_import_runs";
import * as m0013 from "./migrations/0013_host_contact";

/** Static list (no filesystem scan) so it works the same from scripts, tests and the bundled server. */
export const migrations: Record<string, Migration> = {
  "0001_init": m0001,
  "0002_coupons_payouts": m0002,
  "0003_member_scope": m0003,
  "0004_host_slugs": m0004,
  "0005_operations": m0005,
  "0006_guides": m0006,
  "0007_places": m0007,
  "0008_google_place_cache": m0008,
  "0009_place_claims": m0009,
  "0010_content_updated_at": m0010,
  "0011_reviews": m0011,
  "0012_import_runs": m0012,
  "0013_host_contact": m0013,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function migrateToLatest(db: Kysely<any>) {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error;
  return results?.filter((r) => r.status === "Success").map((r) => r.migrationName) ?? [];
}
