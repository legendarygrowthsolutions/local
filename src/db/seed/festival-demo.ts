import type { DiscountRule } from "@/lib/discounts/engine";
import { DEFAULT_WALLET, type Booth, type BoothItem, type EventStaff, type FestivalConfig, type Listing, type OpsPermission, type Session, type TicketType } from "@/contracts";
import { addDays, toISO } from "@/lib/time";
import type { Db } from "../client";
import * as M from "../mappers";
import { loadSeedData } from "./data";

/**
 * DEVELOPMENT AND TESTS ONLY. The demo festival: "Winter Carnival", a 4-day event with per-day
 * entry, add-ons, a two-tier season pass, booths with menus and three event staff.
 *
 * Kept out of `seedDemo` on purpose: the suites assert exactly which listings the demo dataset puts
 * in each city. `npm run db:demo` loads it right after the demo dataset, `npm run festival:demo`
 * adds it to a database that already has data, and tests that want it call `seedFestivalDemo`
 * themselves. Every row has a fixed id and is inserted only if missing, so running it again changes
 * nothing (and never resets prices, stock or balances someone edited).
 */

/** Fixed ids and sign-in phones of the demo festival, for tests and docs. */
export const FESTIVAL_DEMO = {
  listingId: "l_winter_carnival",
  slug: "winter-carnival",
  cityId: "c_nagpur",
  /** An approved demo organiser (Tidewater Collective); its owner signs in with `ownerPhone` and manages the event. */
  hostId: "h_mumbai_1",
  ownerUserId: "u_host",
  ownerPhone: "9000000002",
  firstDay: "2026-12-23",
  sessionIds: ["s_wc_d1", "s_wc_d2", "s_wc_d3", "s_wc_d4"],
  tickets: {
    entry: ["t_wc_entry_d1", "t_wc_entry_d2", "t_wc_entry_d3", "t_wc_entry_d4"],
    dj: ["t_wc_dj_d1", "t_wc_dj_d2", "t_wc_dj_d3", "t_wc_dj_d4"],
    movie: ["t_wc_movie_d1", "t_wc_movie_d2", "t_wc_movie_d3", "t_wc_movie_d4"],
    kart: ["t_wc_kart_d1", "t_wc_kart_d2", "t_wc_kart_d3", "t_wc_kart_d4"],
    /** Winter setup only: paid at the venue, like go-karting. */
    paint: ["t_wc_paint_d1", "t_wc_paint_d2", "t_wc_paint_d3", "t_wc_paint_d4"],
    passTier1: "t_wc_pass_1",
    passTier2: "t_wc_pass_2",
    membership: "t_wc_member",
  },
  /** The member tag the Event Membership gives, and the rule that makes it worth 50% at every food and drinks stall. */
  vipTag: "vip",
  vipFoodRuleId: "dr_wc_vip_fnb",
  booths: { gate: "bt_wc_gate", desk: "bt_wc_desk", topup: "bt_wc_topup", food: "bt_wc_food1", chai: "bt_wc_chai", movie: "bt_wc_movie", kart: "bt_wc_kart", billing: "bt_wc_billing", paint: "bt_wc_paint" },
  staff: {
    gate: { id: "es_wc_gate", phone: "9000000011" },
    desk: { id: "es_wc_desk", phone: "9000000012" },
    booth: { id: "es_wc_booth", phone: "9000000013" },
    /** The food billing counter (winter setup only). */
    billing: { id: "es_wc_billing", phone: "9000000014" },
  },
} as const;

const D = FESTIVAL_DEMO;

/**
 * How the Winter Carnival runs (all of it is per-event setup; another event can choose differently):
 * - No tap cards: the wallet is switched off, so nothing is issued, topped up or charged.
 * - Entry is the ticket QR, scanned at the gate. The box office finds a guest and sees everything they bought
 *   (the Event Membership / VIP ticket and add-ons included) and sells more.
 * - Food is billed at one Food Billing Counter for every stall, paid in cash, UPI or card; each stall gets its
 *   own kitchen ticket. VIPs get their discount when their ticket or number is given at the counter.
 */
export const WINTER_CARNIVAL_SETTINGS = { entryMode: "qr", walletPage: { enabled: false, otp: true } } as const satisfies Pick<FestivalConfig, "entryMode" | "walletPage">;
export const WINTER_CARNIVAL_BOOTHS = {
  desk: { receiptMode: "manual" },
  /** Stalls can reprint the kitchen tickets the counter sent them. */
  food: { kotMode: "manual" },
  billing: { kotMode: "manual", receiptMode: "manual" },
} as const satisfies Record<string, Partial<Booth>>;
/**
 * The tap-card way of running the same event (`setup: "card"`), kept whole: entry is a credit on the card, one
 * per person per day (the box office puts what was booked on the card; the gate taps it), guests can check
 * their balance on the public wallet page, the gate and event stalls take the right credit or show an error,
 * and the recharge counter and box office offer a printed receipt.
 */
export const CARD_ENTRY_SETTINGS = { entryMode: "card", walletPage: { enabled: true, otp: true } } as const satisfies Pick<FestivalConfig, "entryMode" | "walletPage">;
export const CARD_ENTRY_BOOTHS = {
  gate: { creditsPerTap: 1, buyWhenShort: false },
  stall: { creditsPerTap: 1, buyWhenShort: false },
  desk: { receiptMode: "manual" },
  topup: { receiptMode: "manual" },
} as const satisfies Record<string, Partial<Booth>>;
/** The listing's words for the winter setup (no tap cards). */
const WINTER_COPY = {
  description:
    "Four evenings of music, food, movies under the sky and go-karting at the Carnival Grounds.\n\nBook entry for the days you want and add DJ on Track or Movie Night to any of them, or take a Season Pass for all four days. An Event Membership adds VIP status: half price on food and drinks. Show your ticket QR at the gate to enter. Order food at the Food Billing Counter and pay there by cash, UPI or card; members show their ticket for the discount.\n\nThis is a demo listing for development: nothing here is a real event.",
  thingsToKnow: ["One QR for everything you book: show it at the gate", "Add-ons need entry for the same day, or a Season Pass", "Food and drinks are ordered and paid for at the Food Billing Counter", "Members: show your ticket at the counter for your discount", "Movie Night, go-karting and paintball: show your ticket QR at the stall", "Go-karting and paintball are paid at the venue, in cash or UPI"],
};
const DJ_PRICES = [150, 150, 200, 300];

export interface FestivalDemoData {
  listing: Listing;
  sessions: Session[];
  tickets: TicketType[];
  booths: Booth[];
  boothItems: BoothItem[];
  staff: EventStaff[];
  discountRules: DiscountRule[];
}

export type FestivalDemoSetup = "classic" | "card" | "winter";
export interface FestivalDemoOptions {
  /** YYYY-MM-DD, IST: moves the four days; tests use it to put the event around their clock. */
  firstDay?: string;
  /**
   * - `classic` (the default, and what the test suites are written against): the gate scans the ticket QR,
   *   stalls sell a missing credit on the tap, no membership.
   * - `card`: the tap-card event (`CARD_ENTRY_SETTINGS`, `CARD_ENTRY_BOOTHS`): entry on the card, public wallet
   *   page, plus the Event Membership and the VIP food rule.
   * - `winter`: how the Winter Carnival really runs (`WINTER_CARNIVAL_SETTINGS`, `WINTER_CARNIVAL_BOOTHS`): no
   *   tap cards, QR entry, a food billing counter; with the Event Membership and the VIP food rule. The scripts load this one.
   */
  setup?: FestivalDemoSetup;
}

/** The demo festival's rows. `firstDay` (YYYY-MM-DD, IST) moves the four days; tests use it to put the event around their clock. */
export function festivalDemoData(opts: FestivalDemoOptions = {}): FestivalDemoData {
  const firstDay = opts.firstDay ?? D.firstDay;
  const winter = opts.setup === "winter";
  const card = opts.setup === "card";
  const createdAt = toISO(addDays(firstDay, -30), 10 * 60);
  const festival: FestivalConfig = { enabled: true, wallet: { ...DEFAULT_WALLET, enabled: !winter, cardFee: 0 }, ...(winter ? WINTER_CARNIVAL_SETTINGS : card ? CARD_ENTRY_SETTINGS : {}) };
  const listing: Listing = {
    id: D.listingId,
    hostId: D.hostId,
    cityId: D.cityId,
    areaId: "a_nagpur_civil-lines",
    categoryId: "cat_events",
    subcategoryId: "cat_events_festivals",
    templateId: "tpl_ticket_multi",
    slug: D.slug,
    title: "Winter Carnival",
    summary: "Four evenings of music, food, movies under the sky and go-karting. Demo event.",
    description: winter ? WINTER_COPY.description :
      "Four evenings of music, food, movies under the sky and go-karting at the Carnival Grounds.\n\nBook entry for the days you want and add DJ on Track or Movie Night to any of them, or take a Season Pass for all four days. An Event Membership adds VIP status: half price at every food and drinks stall. Show your booking at the Box Office to get your tap card with everything on it: tap at the gate to enter, at the stalls to pay, and add money at the recharge counter.\n\nThis is a demo listing for development: nothing here is a real event.",
    media: [],
    venueName: "Carnival Grounds",
    address: "Carnival Grounds, Civil Lines, Nagpur",
    lat: 21.1594,
    lng: 79.0767,
    ageLimit: "All ages",
    languages: ["Hindi", "English"],
    tags: ["festivals", "events", "paid", "demo"],
    thingsToKnow: winter ? WINTER_COPY.thingsToKnow : ["One QR for everything you book: show it at the Box Office to collect your tap card", "Entry is on the card: one credit per person per day", "Add-ons need entry for the same day, or a Season Pass", "Money left on a tap card after the last day is not refunded", "Go-karting rides are sold at the venue"],
    externalUrl: null,
    status: "live",
    featuredRank: null,
    formFields: [],
    createdAt,
    reviewNote: null,
    visibility: "public",
    shareToken: null,
    inviteOnly: false,
    festival,
  };

  const sessions: Session[] = D.sessionIds.map((id, i) => ({
    id,
    listingId: D.listingId,
    startsAt: toISO(addDays(firstDay, i), 16 * 60),
    endsAt: toISO(addDays(firstDay, i), 23 * 60),
    capacity: 2000,
    sold: 0,
    label: `Day ${i + 1}`,
  }));

  const t = (id: string, patch: Partial<TicketType> & Pick<TicketType, "name" | "price" | "kind" | "itemKey">): TicketType => ({
    id, listingId: D.listingId, sessionId: null, description: "", qty: 9999, sold: 0, perOrderMax: 10, isPass: patch.kind === "pass", counterPrice: null, channel: "both", includes: null, ...patch,
  });
  const tickets: TicketType[] = [
    ...D.tickets.entry.map((id, i) => t(id, { sessionId: D.sessionIds[i], name: "Entry", description: "Admission for the day", price: 100, counterPrice: 150, qty: 2000, kind: "entry", itemKey: "entry" })),
    ...D.tickets.dj.map((id, i) => t(id, { sessionId: D.sessionIds[i], name: "DJ on Track", description: "The late set on the main track", price: DJ_PRICES[i], qty: 500, kind: "addon", itemKey: "dj" })),
    ...D.tickets.movie.map((id, i) => t(id, { sessionId: D.sessionIds[i], name: "Movie Night", description: "Open-air screening, one seat", price: 250, qty: 300, kind: "addon", itemKey: "movie-night" })),
    ...D.tickets.kart.map((id, i) => t(id, { sessionId: D.sessionIds[i], name: "Go-Karting ride", description: "One ride, sold at the venue", price: 200, kind: "addon", itemKey: "go-karting", channel: "counter" })),
    ...(winter ? D.tickets.paint.map((id, i) => t(id, { sessionId: D.sessionIds[i], name: "Paintball", description: "One game, paid at the venue", price: 300, kind: "addon", itemKey: "paintball", channel: "counter" })) : []),
    // Tiers of one pass, in sale order: the second goes on sale when the first 100 are gone.
    t(D.tickets.passTier1, {
      name: "Season Pass (first 100)", description: "All 4 days + 1 Movie Night + 1 Go-Karting ride", price: 500, qty: 100, perOrderMax: 6, kind: "pass", itemKey: "season-pass",
      includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }] },
    }),
    t(D.tickets.passTier2, { name: "Season Pass", description: "Entry on all 4 days", price: 500, perOrderMax: 6, kind: "pass", itemKey: "season-pass", includes: { entryAllDays: true, credits: [] } }),
    // Its own product (its own item key), sold alongside the Season Pass rather than as a tier of it.
    ...(!winter && !card ? [] : [t(D.tickets.membership, {
      name: "Event Membership", description: "VIP for all 4 days: entry every day, 1 Movie Night, 1 Go-Karting ride and 50% off food and drinks", price: 10_000, perOrderMax: 4, kind: "pass", itemKey: "event-membership",
      includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }], tags: [D.vipTag] },
    })]),
  ];

  const booth = (id: string, sort: number, name: string, type: Booth["type"], patch: Partial<Booth> = {}): Booth => ({ id, listingId: D.listingId, name, type, itemKey: null, allowCustomAmount: false, active: true, sort, gstRate: 0, gstInclusive: true, vendor: null, kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: type === "activity", ...patch });
  const booths: Booth[] = [
    booth(D.booths.gate, 0, "Main Gate", "gate", card ? CARD_ENTRY_BOOTHS.gate : {}),
    booth(D.booths.desk, 1, "Box Office", "desk", winter ? WINTER_CARNIVAL_BOOTHS.desk : card ? CARD_ENTRY_BOOTHS.desk : {}),
    booth(D.booths.topup, 2, "Recharge Counter", "topup", card ? CARD_ENTRY_BOOTHS.topup : {}),
    booth(D.booths.food, 3, "Food Court 1", "fnb", winter ? WINTER_CARNIVAL_BOOTHS.food : {}),
    booth(D.booths.chai, 4, "Chai Stall", "fnb", { allowCustomAmount: true, ...(winter ? WINTER_CARNIVAL_BOOTHS.food : {}) }),
    booth(D.booths.movie, 5, "Movie Hall", "activity", { itemKey: "movie-night", ...(card ? CARD_ENTRY_BOOTHS.stall : {}) }),
    booth(D.booths.kart, 6, "Go-Kart Track", "activity", { itemKey: "go-karting", ...(card ? CARD_ENTRY_BOOTHS.stall : {}) }),
    ...(winter ? [booth(D.booths.billing, 7, "Food Billing Counter", "billing", WINTER_CARNIVAL_BOOTHS.billing), booth(D.booths.paint, 8, "Paintball Arena", "activity", { itemKey: "paintball" })] : []),
  ];
  const menu = (boothId: string, items: [string, number][]): BoothItem[] => items.map(([name, price], i) => ({ id: `bi_${boothId.slice(3)}_${i + 1}`, boothId, listingId: D.listingId, name, price, active: true, sort: i }));
  const boothItems: BoothItem[] = [
    ...menu(D.booths.food, [["Pav Bhaji", 120], ["Veg Momos", 100], ["Paneer Tikka Roll", 150], ["Masala Fries", 90], ["Cold Coffee", 80], ["Water Bottle", 20]]),
    ...menu(D.booths.chai, [["Masala Chai", 20], ["Bun Maska", 40], ["Samosa", 25]]),
  ];

  const person = (who: { id: string; phone: string }, name: string, boothIds: string[], permissions: OpsPermission[]): EventStaff => ({ id: who.id, listingId: D.listingId, phone: who.phone, userId: null, name, boothIds, permissions, status: "active", createdAt });
  const staff: EventStaff[] = [
    person(D.staff.gate, "Gate staff (demo)", [D.booths.gate], ["scan", "lookup"]),
    person(D.staff.desk, "Desk & top-up (demo)", [D.booths.desk, D.booths.topup], ["scan", "issue_card", "sell", "topup", "comp_topup", "refund", "lookup", "stats"]),
    person(D.staff.booth, "Food & activities (demo)", [D.booths.food, D.booths.chai, D.booths.movie, D.booths.kart, ...(winter ? [D.booths.paint] : [])], winter ? ["charge", "menu", "lookup", "sell"] : ["charge", "menu", "lookup"]),
    ...(winter ? [person(D.staff.billing, "Food billing (demo)", [D.booths.billing], ["bill", "discount", "refund"])] : []),
  ];
  // VIPs (the Event Membership's tag, or anyone tagged by hand) pay half at every food and drinks stall of the event.
  const discountRules: DiscountRule[] = !winter && !card ? [] : [
    { id: D.vipFoodRuleId, hostId: D.hostId, listingId: D.listingId, name: "VIP: 50% off food & drinks", active: true, target: "stall", boothIds: null, kind: "pct", value: 50, maxDiscount: null, audience: "tag", tag: D.vipTag, createdAt },
  ];
  return { listing, sessions, tickets, booths, boothItems, staff, discountRules };
}

/** Insert the rows whose ids aren't in `table` yet; returns how many it added. */
async function insertMissing<R extends { id: string }>(db: Db, table: string, rows: R[]): Promise<number> {
  if (!rows.length) return 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const any = db as any;
  const have = new Set<string>((await any.selectFrom(table).select("id").where("id", "in", rows.map((r) => r.id)).execute()).map((r: { id: string }) => r.id));
  const missing = rows.filter((r) => !have.has(r.id));
  if (missing.length) await any.insertInto(table).values(missing).execute();
  return missing.length;
}

/**
 * The demo's tickets that are missing (those `only` picks, default all), each placed right after the ticket before
 * it in the demo's order, the rows after it moving down one. A ticket added to a carnival loaded earlier (whose
 * order numbers the setup editor may have changed) lands where a fresh load puts it: Paintball after Go-Karting,
 * not among the passes or above everything. Returns the ids added.
 */
async function insertTicketsInOrder(db: Db, tickets: TicketType[], only: (t: TicketType) => boolean = () => true): Promise<string[]> {
  const rows = await db.selectFrom("ticketTypes").select(["id", "sort"]).where("listingId", "=", D.listingId).execute();
  const at = new Map(rows.map((r) => [r.id, Number(r.sort)]));
  const missing = tickets.filter((t) => only(t) && !at.has(t.id));
  if (!missing.length) return [];
  // A fresh load: the demo's own order.
  if (!at.size) {
    await db.insertInto("ticketTypes").values(tickets.flatMap((t, i) => (only(t) ? [M.ticketToRow(t, i)] : []))).execute();
    return missing.map((t) => t.id);
  }
  for (const t of missing) {
    const before = tickets.slice(0, tickets.indexOf(t)).reverse().find((x) => at.has(x.id));
    const sort = before ? at.get(before.id)! + 1 : Math.min(...at.values());
    await db.updateTable("ticketTypes").set((eb) => ({ sort: eb("sort", "+", 1) })).where("listingId", "=", D.listingId).where("sort", ">=", sort).execute();
    for (const [id, n] of at) if (n >= sort) at.set(id, n + 1);
    await db.insertInto("ticketTypes").values(M.ticketToRow(t, sort)).execute();
    at.set(t.id, sort);
  }
  return missing.map((t) => t.id);
}

/**
 * Load the demo festival into a migrated database that has the reference data. Idempotent.
 * On the demo dataset the host and its owner already exist; on any other development database the
 * same organiser (host, owner account, membership) is created first so there is someone to sign in as.
 * Returns how many rows it added per table.
 */
export async function seedFestivalDemo(db: Db, opts: FestivalDemoOptions = {}): Promise<Record<string, number>> {
  if (process.env.NODE_ENV === "production") throw new Error("refusing to load the demo festival with NODE_ENV=production");
  const d = festivalDemoData(opts);
  const added: Record<string, number> = {};
  await db.transaction().execute(async (trx) => {
    if (!(await trx.selectFrom("cities").select("id").where("id", "=", D.cityId).executeTakeFirst())) throw new Error(`city ${D.cityId} is missing: load the reference data first (npm run db:ensure)`);

    // The organiser, from the demo fixtures. Outside the demo dataset its home city may not exist; use the event's.
    const seed = loadSeedData();
    const host = seed.hosts.find((h) => h.id === D.hostId)!;
    const homeCity = (await trx.selectFrom("cities").select("id").where("id", "=", host.cityId).executeTakeFirst()) ? host.cityId : D.cityId;
    added.hosts = await insertMissing(trx, "hosts", [{ ...M.hostToRow({ ...host, cityId: homeCity }), updatedAt: new Date().toISOString() }]);
    if (added.hosts) await insertMissing(trx, "hostDocuments", host.documents.map((doc, i) => M.hostDocToRow(host.id, doc, i)));
    const owner = seed.users.find((u) => u.id === D.ownerUserId)!;
    // Their number may already be an account here (someone signed in with it): use that one.
    const existing = await trx.selectFrom("users").select("id").where("phone", "=", owner.phone).executeTakeFirst();
    const ownerId = existing?.id ?? owner.id;
    added.users = existing ? 0 : await insertMissing(trx, "users", [M.userToRow({ ...owner, cityId: homeCity })]);
    const member = seed.hostMembers.find((m) => m.hostId === D.hostId && m.role === "owner")!;
    const hasOwner = await trx.selectFrom("hostMembers").select("id").where("hostId", "=", D.hostId).where("role", "=", "owner").executeTakeFirst();
    added.hostMembers = hasOwner ? 0 : await insertMissing(trx, "hostMembers", [M.memberToRow({ ...member, userId: ownerId })]);

    added.listings = await insertMissing(trx, "listings", [{ ...M.listingToRow(d.listing), updatedAt: new Date().toISOString() }]);
    added.listingSessions = await insertMissing(trx, "listingSessions", d.sessions.map(M.sessionToRow));
    added.ticketTypes = (await insertTicketsInOrder(trx, d.tickets)).length;
    added.booths = await insertMissing(trx, "booths", d.booths.map(M.boothToRow));
    added.boothItems = await insertMissing(trx, "boothItems", d.boothItems.map(M.boothItemToRow));
    added.eventStaff = await insertMissing(trx, "eventStaff", d.staff.map(M.staffToRow));
    added.discountRules = await insertMissing(trx, "discountRules", d.discountRules.map(ruleRow));
  });
  return added;
}

const ruleRow = (r: DiscountRule) => ({
  id: r.id, hostId: r.hostId, listingId: r.listingId, name: r.name, active: r.active ? 1 : 0, target: r.target, boothIds: r.boothIds ? JSON.stringify(r.boothIds) : null,
  kind: r.kind, value: Math.round(r.value * 100), maxDiscount: r.maxDiscount == null ? null : Math.round(r.maxDiscount * 100), audience: r.audience, tag: r.tag, createdBy: null, createdAt: r.createdAt, updatedAt: new Date().toISOString(),
});

/**
 * Switch an EXISTING Winter Carnival over to a setup. `seedFestivalDemo` only ever inserts missing rows, so
 * a carnival loaded earlier keeps its old settings until this runs.
 * - `winter` (the default: how the event runs now): tap cards off, QR entry, the public wallet page off, the
 *   Food Billing Counter and its demo operator added, the listing's words updated (only if nobody edited them).
 *   Nothing is deleted: cards already issued, their balances and the recharge counter stay as they are, and
 *   switching tap cards back on in the event setup brings every card screen back.
 * - `card`: the tap-card event (entry on the card, wallet page, gates and stalls that refuse rather than sell,
 *   receipts at the recharge counter and box office).
 * Both add the Event Membership and the VIP food rule when missing. Prices, stock, menus, existing staff,
 * cards and balances are left alone. Running it again changes nothing. Returns what it changed.
 */
export async function applyWinterCarnivalSetup(db: Db, setup: "winter" | "card" = "winter"): Promise<string[]> {
  if (process.env.NODE_ENV === "production") throw new Error("refusing to change the demo festival with NODE_ENV=production");
  const changed: string[] = [];
  const winter = setup === "winter";
  await db.transaction().execute(async (trx) => {
    const row = await trx.selectFrom("listings").select(["id", "festival", "description", "thingsToKnow"]).where("id", "=", D.listingId).executeTakeFirst();
    if (!row) throw new Error(`listing ${D.listingId} is missing: load the demo festival first (npm run festival:demo)`);
    const stored = (row.festival ? JSON.parse(row.festival) : {}) as Partial<FestivalConfig>;
    const next = { ...stored, enabled: true, wallet: { ...DEFAULT_WALLET, ...(stored.wallet ?? {}), enabled: !winter }, ...(winter ? WINTER_CARNIVAL_SETTINGS : CARD_ENTRY_SETTINGS) };
    if (JSON.stringify(stored) !== JSON.stringify(next)) {
      await trx.updateTable("listings").set({ festival: JSON.stringify(next) }).where("id", "=", D.listingId).execute();
      changed.push(`event settings (tap cards: ${next.wallet.enabled ? "on" : "off"}, entry: ${next.entryMode}, wallet page: ${next.walletPage.enabled ? `on, login code ${next.walletPage.otp ? "on" : "off"}` : "off"})`);
    }
    const data = festivalDemoData({ setup });
    if (winter) {
      // The public page's words, when they are still the tap-card ones this seed wrote.
      // The demo listing's own words still talk about tap cards (any earlier version of this seed wrote them).
      const now = M.listingToRow(data.listing);
      if (/tap card/i.test(`${row.description} ${row.thingsToKnow}`) && row.description !== now.description) {
        await trx.updateTable("listings").set({ description: now.description, thingsToKnow: now.thingsToKnow }).where("id", "=", D.listingId).execute();
        changed.push("listing description (no tap cards)");
      }
    }
    const want: [string, { name?: string; receiptMode?: string; kotMode?: string; creditsPerTap?: number; buyWhenShort?: number }][] = winter
      ? [
          [D.booths.desk, { name: "Box Office", receiptMode: "manual" }],
          [D.booths.food, { kotMode: "manual" }],
          [D.booths.chai, { kotMode: "manual" }],
        ]
      : [
          [D.booths.gate, { creditsPerTap: 1, buyWhenShort: 0 }],
          [D.booths.desk, { name: "Box Office", receiptMode: "manual" }],
          [D.booths.topup, { name: "Recharge Counter", receiptMode: "manual" }],
          [D.booths.movie, { creditsPerTap: 1, buyWhenShort: 0 }],
          [D.booths.kart, { creditsPerTap: 1, buyWhenShort: 0 }],
        ];
    for (const [id, patch] of want) {
      const b = await trx.selectFrom("booths").selectAll().where("id", "=", id).executeTakeFirst();
      if (!b) continue;
      // A stall that already prints its tickets by itself keeps doing so.
      const diff = Object.entries(patch).filter(([k, v]) => (b as unknown as Record<string, unknown>)[k] !== v && !(k === "kotMode" && b.kotMode !== "off"));
      if (!diff.length) continue;
      await trx.updateTable("booths").set(Object.fromEntries(diff)).where("id", "=", id).execute();
      changed.push(`${patch.name ?? b.name}: ${diff.map(([k, v]) => `${k} = ${v}`).join(", ")}`);
    }
    if (winter) {
      if (await insertMissing(trx, "booths", data.booths.filter((b) => b.id === D.booths.billing).map(M.boothToRow))) changed.push("Food Billing Counter added");
      if (await insertMissing(trx, "eventStaff", data.staff.filter((p) => p.id === D.staff.billing.id).map(M.staffToRow))) changed.push(`food billing operator added (${D.staff.billing.phone})`);
    }
    if (winter) {
      // Paintball: paid at the venue like go-karting, with its own stall the demo stall operator works.
      if ((await insertTicketsInOrder(trx, data.tickets, (t) => t.itemKey === "paintball")).length) changed.push("Paintball (paid at the venue) added");
      if (await insertMissing(trx, "booths", data.booths.filter((b) => b.id === D.booths.paint).map(M.boothToRow))) changed.push("Paintball Arena added");
      const stallOp = await trx.selectFrom("eventStaff").select(["id", "boothIds"]).where("id", "=", D.staff.booth.id).executeTakeFirst();
      const seeded = JSON.stringify([D.booths.food, D.booths.chai, D.booths.movie, D.booths.kart]);
      if (stallOp && stallOp.boothIds === seeded) {
        await trx.updateTable("eventStaff").set({ boothIds: JSON.stringify([D.booths.food, D.booths.chai, D.booths.movie, D.booths.kart, D.booths.paint]) }).where("id", "=", D.staff.booth.id).execute();
        changed.push(`stall operator (${D.staff.booth.phone}) works the Paintball Arena`);
      }
    }
    if (winter) {
      // The demo stall operator may sell a stall's add-on on the spot, when their permissions are still the ones this seed gave.
      const op = await trx.selectFrom("eventStaff").select(["id", "permissions"]).where("id", "=", D.staff.booth.id).executeTakeFirst();
      if (op && op.permissions === JSON.stringify(["charge", "menu", "lookup"])) {
        await trx.updateTable("eventStaff").set({ permissions: JSON.stringify(["charge", "menu", "lookup", "sell"]) }).where("id", "=", D.staff.booth.id).execute();
        changed.push(`stall operator (${D.staff.booth.phone}) can sell a stall's add-on`);
      }
    }
    // The Event Membership and its VIP food rule, when the carnival was loaded before they existed (inserted only if missing).
    if ((await insertTicketsInOrder(trx, data.tickets, (t) => t.id === D.tickets.membership)).length) changed.push("Event Membership pass added");
    if (await insertMissing(trx, "discountRules", data.discountRules.map(ruleRow))) changed.push("VIP food rule added");
    // Staff devices re-read the setup within seconds.
    if (changed.length) await trx.updateTable("listings").set((eb) => ({ opsVersion: eb("opsVersion", "+", 1) })).where("id", "=", D.listingId).execute();
  });
  return changed;
}
