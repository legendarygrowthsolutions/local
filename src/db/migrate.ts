import { Migrator, type Migration } from "kysely/migration";
import type { Kysely } from "kysely";
import * as m0001 from "./migrations/0001_init";
import * as m0002 from "./migrations/0002_coupons_payouts";
import * as m0003 from "./migrations/0003_member_scope";
import * as m0004 from "./migrations/0004_host_slugs";
import * as m0005 from "./migrations/0005_operations";
import * as m0006 from "./migrations/0006_private_events";
import * as m0007 from "./migrations/0007_host_mode";
import * as m0008 from "./migrations/0008_private_event_reference";
import * as m0009 from "./migrations/0009_guides";
import * as m0010 from "./migrations/0010_places";
import * as m0011 from "./migrations/0011_google_place_cache";
import * as m0012 from "./migrations/0012_place_claims";
import * as m0013 from "./migrations/0013_content_updated_at";
import * as m0014 from "./migrations/0014_reviews";
import * as m0015 from "./migrations/0015_import_runs";
import * as m0016 from "./migrations/0016_host_contact";
import * as m0017 from "./migrations/0017_festival";
import * as m0018 from "./migrations/0018_booth_gst";
import * as m0019 from "./migrations/0019_booth_vendor";
import * as m0020 from "./migrations/0020_listing_offers";
import * as m0021 from "./migrations/0021_play_sessions";
import * as m0022 from "./migrations/0022_discounts";
import * as m0023 from "./migrations/0023_booth_kot";
import * as m0024 from "./migrations/0024_listing_terms";
import * as m0025 from "./migrations/0025_otp_delivery";
import * as m0026 from "./migrations/0026_team_roles";
import * as m0027 from "./migrations/0027_ticket_gst";
import * as m0028 from "./migrations/0028_booking_gst";
import * as m0029 from "./migrations/0029_user_notifications";
import * as m0030 from "./migrations/0030_broadcasts";
import * as m0031 from "./migrations/0031_club_members";
import * as m0032 from "./migrations/0032_blog";
import * as m0033 from "./migrations/0033_place_editorial";
import * as m0034 from "./migrations/0034_host_gateway_accounts";
import * as m0035 from "./migrations/0035_listing_password";
import * as m0036 from "./migrations/0036_booth_counters";
import * as m0037 from "./migrations/0037_food_bills";
import * as m0038 from "./migrations/0038_ticket_featured";
import * as m0039 from "./migrations/0039_ticket_section";
import * as m0040 from "./migrations/0040_booking_import";
import * as m0041 from "./migrations/0041_sold_here";
import * as m0042 from "./migrations/0042_guest_lists";
import * as m0043 from "./migrations/0043_split_payments";
import * as m0044 from "./migrations/0044_gst_included";
import * as m0045 from "./migrations/0045_listing_whatsapp";

/** Static list (no filesystem scan) so it works the same from scripts, tests and the bundled server. */
export const migrations: Record<string, Migration> = {
  "0001_init": m0001,
  "0002_coupons_payouts": m0002,
  "0003_member_scope": m0003,
  "0004_host_slugs": m0004,
  "0005_operations": m0005,
  "0006_private_events": m0006,
  "0007_host_mode": m0007,
  "0008_private_event_reference": m0008,
  "0009_guides": m0009,
  "0010_places": m0010,
  "0011_google_place_cache": m0011,
  "0012_place_claims": m0012,
  "0013_content_updated_at": m0013,
  "0014_reviews": m0014,
  "0015_import_runs": m0015,
  "0016_host_contact": m0016,
  "0017_festival": m0017,
  "0018_booth_gst": m0018,
  "0019_booth_vendor": m0019,
  "0020_listing_offers": m0020,
  "0021_play_sessions": m0021,
  "0022_discounts": m0022,
  "0023_booth_kot": m0023,
  "0024_listing_terms": m0024,
  "0025_otp_delivery": m0025,
  "0026_team_roles": m0026,
  "0027_ticket_gst": m0027,
  "0028_booking_gst": m0028,
  "0029_user_notifications": m0029,
  "0030_broadcasts": m0030,
  "0031_club_members": m0031,
  "0032_blog": m0032,
  "0033_place_editorial": m0033,
  "0034_host_gateway_accounts": m0034,
  "0035_listing_password": m0035,
  "0036_booth_counters": m0036,
  "0037_food_bills": m0037,
  "0038_ticket_featured": m0038,
  "0039_ticket_section": m0039,
  "0040_booking_import": m0040,
  "0041_sold_here": m0041,
  "0042_guest_lists": m0042,
  "0043_split_payments": m0043,
  "0044_gst_included": m0044,
  "0045_listing_whatsapp": m0045,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function migrateToLatest(db: Kysely<any>) {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  if (error) throw error;
  return results?.filter((r) => r.status === "Success").map((r) => r.migrationName) ?? [];
}
