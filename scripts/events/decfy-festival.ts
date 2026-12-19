/**
 * DECFY 2026 set up like the Winter Carnival on staging (its event tools as configured there on 19 Dec 2026), with no
 * convenience fee and no cancellations or refunds. Run after `npm run events:decfy`:
 *
 *   npx tsx --conditions=react-server scripts/events/decfy-festival.ts      (DATABASE_URL)
 *
 * - Booking rules: DECFY gets its own copy of the "Ticketed (multi-day)" template with a 0% convenience fee, cancellation
 *   "none" (the booking page says non-refundable; guests can't cancel) and no date changes. Other events are untouched.
 * - Tickets: DECFY's day entry stays as on District (₹118, ₹118, ₹236, ₹236). Added like the carnival: DJ on Track and
 *   Movie Night per day, Go-Karting ride per day (sold at the venue, as on the carnival), Season Pass in two tiers (the
 *   first 100 include 1 Movie Night and 1 Go-Karting ride) and the Event Membership (VIP tag). Prices are the carnival's.
 * - Counters: Main Gate, Box Office, Recharge Counter, Food Court 1, Chai Stall, Movie Hall, Go-Kart Track and Food
 *   Billing Counter, with the carnival's receipt, kitchen-ticket and GST settings. Not copied: the carnival's demo menus,
 *   demo vendor details and demo staff numbers (Halff Time adds its own in Event tools).
 * - VIP rules: 20% off tickets, 50% off food at every stall (and at Food Court 1).
 * Idempotent: everything is keyed by fixed ids; existing rows are updated to this setup.
 */
import "../load-env";
import { closeDb, withTransaction } from "../../src/db/client";
import { repo } from "../../src/repositories";
import { STANDARD_TICKET, type Booth, type JourneyTemplate, type TicketType } from "../../src/contracts";
import type { DiscountRule } from "../../src/lib/discounts/engine";

const LISTING_ID = "l_decfy_2026";
const HOST_ID = "h_halff_time";
const TEMPLATE_ID = "tpl_ticket_multi_nofee";
const DAYS = [1, 2, 3, 4];
const now = new Date().toISOString();
/** `o` without the given keys (what an update may change). */
const without = <T extends object, K extends keyof T>(o: T, keys: K[]): Omit<T, K> => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;

async function main() {
  const listing = await repo.listings.byId(LISTING_ID);
  if (!listing) throw new Error("DECFY 2026 isn't in this database: run `npm run events:decfy` first");
  const sessions = (await repo.listings.sessions([LISTING_ID])).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (sessions.length !== 4) throw new Error(`expected 4 days, found ${sessions.length}`);
  const sid = (day: number) => sessions[day - 1].id;

  // 1. DECFY's own booking rules: no fee, non-refundable, no date changes.
  const base = await repo.templates.byId("tpl_ticket_multi");
  if (!base) throw new Error("template tpl_ticket_multi is missing");
  const tpl: JourneyTemplate = {
    ...base,
    id: TEMPLATE_ID,
    name: "Ticketed (multi-day), no fee, non-refundable",
    description: "Multi-day tickets with no convenience fee. Bookings can't be cancelled, refunded or moved.",
    fees: { ...base.fees, convenienceFeePct: 0, convenienceFeeFlat: 0 },
    cancellation: { policy: "none", hoursBefore: 0, refundPct: 0 },
    reschedule: { ...base.reschedule, allowed: false },
  };
  const tickets: TicketType[] = [];
  const t = (id: string, p: Partial<TicketType> & Pick<TicketType, "name" | "price" | "kind" | "itemKey">): TicketType => ({
    ...STANDARD_TICKET, id, listingId: LISTING_ID, sessionId: null, description: "", qty: 9999, sold: 0, perOrderMax: 10, isPass: p.kind === "pass", gstPct: 0,
    counterPrice: null, channel: "both", includes: null, ...p,
  });
  const DJ = [150, 150, 200, 300];
  for (const d of DAYS) tickets.push(t(`t_decfy_dj_d${d}`, { sessionId: sid(d), name: "DJ on Track", description: "The late set on the main track", price: DJ[d - 1], qty: 500, kind: "addon", itemKey: "dj" }));
  for (const d of DAYS) tickets.push(t(`t_decfy_movie_d${d}`, { sessionId: sid(d), name: "Movie Night", description: "Open-air screening, one seat", price: 250, qty: 300, kind: "addon", itemKey: "movie-night" }));
  for (const d of DAYS) tickets.push(t(`t_decfy_kart_d${d}`, { sessionId: sid(d), name: "Go-Karting ride", description: "One ride, sold at the venue", price: 200, kind: "addon", itemKey: "go-karting", channel: "counter" }));
  tickets.push(
    t("t_decfy_pass_1", { name: "Season Pass (first 100)", description: "All 4 days + 1 Movie Night + 1 Go-Karting ride", price: 500, qty: 100, perOrderMax: 6, kind: "pass", itemKey: "season-pass",
      includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }] } }),
    t("t_decfy_pass_2", { name: "Season Pass", description: "Entry on all 4 days", price: 500, perOrderMax: 6, kind: "pass", itemKey: "season-pass", featured: true, includes: { entryAllDays: true, credits: [] } }),
    t("t_decfy_member", { name: "Event Membership", description: "VIP for all 4 days: entry every day, 1 Movie Night, 1 Go-Karting ride, 20% off tickets and 50% off food and drinks", price: 10_000, perOrderMax: 4, kind: "pass", itemKey: "event-membership", featured: true,
      includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }], tags: ["vip"] } }),
  );

  const booth = (id: string, sort: number, name: string, type: Booth["type"], p: Partial<Booth> = {}): Booth => ({
    id, listingId: LISTING_ID, name, type, itemKey: null, allowCustomAmount: false, active: true, sort, gstRate: 0, gstInclusive: true, vendor: null,
    kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: false, ...p,
  });
  const booths: Booth[] = [
    booth("bo_decfy_gate", 0, "Main Gate", "gate"),
    booth("bo_decfy_desk", 1, "Box Office", "desk", { receiptMode: "manual", buyWhenShort: true }),
    booth("bo_decfy_topup", 2, "Recharge Counter", "topup", { receiptMode: "manual", buyWhenShort: true }),
    booth("bo_decfy_food1", 3, "Food Court 1", "fnb", { allowCustomAmount: true, gstRate: 5, kotMode: "manual", kotCopies: 2, buyWhenShort: true }),
    booth("bo_decfy_chai", 4, "Chai Stall", "fnb", { allowCustomAmount: true, kotMode: "manual", buyWhenShort: true }),
    booth("bo_decfy_movie", 5, "Movie Hall", "activity", { itemKey: "movie-night" }),
    booth("bo_decfy_kart", 6, "Go-Kart Track", "activity", { itemKey: "go-karting" }),
    booth("bo_decfy_billing", 7, "Food Billing Counter", "billing", { kotMode: "manual", receiptMode: "manual" }),
  ];
  const rule = (id: string, name: string, p: Pick<DiscountRule, "target" | "boothIds" | "value">): DiscountRule => ({
    id, hostId: HOST_ID, listingId: LISTING_ID, name, active: true, kind: "pct", maxDiscount: null, audience: "tag", tag: "vip", createdAt: now, ...p,
  });
  const rules = [
    rule("dr_decfy_vip_food1", "VIP half price", { target: "stall", boothIds: ["bo_decfy_food1"], value: 50 }),
    rule("dr_decfy_vip_tickets", "VIP tickets 20%", { target: "tickets", boothIds: null, value: 20 }),
    rule("dr_decfy_vip_fnb", "VIP: 50% off food & drinks", { target: "stall", boothIds: null, value: 50 }),
  ];

  await withTransaction(async () => {
    if (await repo.templates.byId(TEMPLATE_ID)) await repo.templates.update(TEMPLATE_ID, tpl);
    else await repo.templates.insert(tpl);
    await repo.listings.update(LISTING_ID, { templateId: TEMPLATE_ID });

    const have = new Set((await repo.listings.ticketTypes([LISTING_ID])).map((x) => x.id));
    let sort = have.size;
    for (const x of tickets) {
      if (have.has(x.id)) await repo.listings.updateTicketType(x.id, without(x, ["id", "listingId", "sold"]));
      else await repo.listings.insertTicketType(x, sort++);
    }

    const boothsHave = new Set((await repo.festival.booths.listByListing(LISTING_ID)).map((b) => b.id));
    for (const b of booths) {
      if (boothsHave.has(b.id)) await repo.festival.booths.update(b.id, without(b, ["id", "listingId"]));
      else await repo.festival.booths.insert(b);
    }

    for (const r of rules) {
      if (await repo.discounts.rules.byId(r.id)) await repo.discounts.rules.update(r, now);
      else await repo.discounts.rules.insert(r, null);
    }
  });

  const all = await repo.listings.ticketTypes([LISTING_ID]);
  console.log(`DECFY 2026: template ${TEMPLATE_ID} (no fee, non-refundable), ${all.length} tickets, ${booths.length} counters, ${rules.length} VIP rules`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
