import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ListingDetail } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { NO_HELD_ENTRY, type HeldEntry } from "@/lib/festival/cart";
import { getListingDetailById } from "@/services/discover";
import { setupTestDb } from "@/test/db";
import { festivalCart, festivalPick, matchedDraft, matchEntry } from "./festival-format";
import { FestivalBreakdown, FestivalSelect } from "./festival-select";

// Two weeks before the event (23-26 Dec 2026).
const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const T = D.tickets;
const [S1, S2] = D.sessionIds;
let d: ListingDetail;

beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  d = await getListingDetailById(D.listingId, { now: NOW });
});

/** Server-render the picker and the order summary for a draft; returns the visible text. */
function render(draft: { days?: string[]; tickets: Record<string, number> }, held: HeldEntry = NO_HELD_ENTRY, detail: ListingDetail = d) {
  const d = detail;
  const pick = festivalPick(d.ticketTypes, d.sessions, draft, held, NOW);
  const cart = festivalCart(d.ticketTypes, d.sessions, pick, { now: NOW, maxPerType: d.template.rules.maxPerOrder, held });
  const html =
    renderToString(createElement(FestivalSelect, { d, draft, patch: () => {}, pick, cart, held, signedIn: true, policy: "Free cancellation up to 72 hours before the start." })) +
    "<hr>" +
    renderToString(createElement(FestivalBreakdown, { pick, cart }));
  const text = html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  return { text, cart, pick };
}

describe("FestivalSelect renders", () => {
  it("an empty draft: passes, then the four days with their entry price; no head count; extras on show", () => {
    const { text } = render({ tickets: {} });
    expect(text).toContain("Passes Entry on all 4 days");
    expect(text).toContain("Season Pass (first 100)");
    expect(text).toContain("All 4 days · 1 × Movie Night · 1 × Go-Karting ride");
    expect(text).toContain("100 left");
    expect(text).toContain("₹500");
    expect(text).toContain("Day tickets");
    expect(text).toMatch(/Wed, 23 Dec Day 1 · .*? ₹100/);
    expect(text).toMatch(/Sat, 26 Dec Day 4 · .*? ₹100/);
    expect(text).not.toContain("How many people");
    expect(text.match(/DJ on Track ₹/g)).toHaveLength(4); // every day's extras, before any entry is picked
    expect(text).toContain("Entry is added to match your extras");
    expect(text).not.toContain("Admission for the day"); // descriptions aren't shown
  });

  it("day tickets are plain quantities; a day's extras show under it as chips, priced per day", () => {
    const { text, cart, pick } = render({ tickets: { [T.entry[0]]: 2, [T.dj[0]]: 1, [T.entry[3]]: 2, [T.movie[3]]: 2 } });
    expect(cart).toMatchObject({ ok: true, total: 200 + 150 + 200 + 500 });
    expect(pick.days.filter((x) => x.selected).map((x) => x.session.id)).toEqual([S1, D.sessionIds[3]]);
    expect(text).toContain("DJ on Track ₹150"); // Day 1
    expect(text).toContain("DJ on Track ₹300"); // Day 4 costs more
    expect(text).toContain("Movie Night ₹250");
    expect(text).not.toContain("Go-Karting ride ₹200"); // sold only at the venue: not listed online
    expect(text).not.toContain("Buy at the venue");
    expect(text).toMatch(/Day 1 · Wed, 23 Dec Entry × 2 ₹200 DJ on Track × 1 ₹150/);
    expect(text).toMatch(/Day 4 · Sat, 26 Dec Entry × 2 ₹200 Movie Night × 2 ₹500/);
  });

  it("with a pass, every day says so and offers extras; entry isn't charged", () => {
    const { text, cart } = render({ tickets: { [T.passTier1]: 2, [T.dj[1]]: 2 } });
    expect(cart).toMatchObject({ ok: true, total: 1000 + 300 });
    expect(cart.lines.some((l) => l.kind === "entry")).toBe(false);
    expect(text).toContain("Your pass covers entry: add extras to any day");
    expect(text).toContain("Entry with your pass");
    expect(text).toMatch(/Day 2 · Thu, 24 Dec Entry × 2 with pass DJ on Track × 2 ₹300/);
    expect(text).toMatch(/All days Season Pass \(first 100\) × 2 ₹1,000/);
  });

  it("a pass and day tickets for others in one order", () => {
    const { cart } = render({ tickets: { [T.passTier1]: 1, [T.entry[0]]: 2 } });
    expect(cart).toMatchObject({ ok: true, total: 500 + 200 });
  });

  it("someone who already holds Day 1 entry: says so and offers extras for that day", () => {
    const { text, cart } = render({ days: [S1], tickets: { [T.movie[0]]: 1 } }, { pass: false, entryDays: [S1] });
    expect(cart).toMatchObject({ ok: true, total: 250 });
    expect(text).toContain("You already have entry for Day 1.");
    expect(text).toContain("You have entry");
    expect(text).toMatch(/Day 1 · Wed, 23 Dec Entry already booked Movie Night × 1 ₹250/);
  });

  it("shows a cart problem next to the day it is about", () => {
    const { text, cart } = render({ tickets: { [T.entry[0]]: 1, [T.dj[0]]: 9 } });
    expect(cart.ok).toBe(false);
    expect(text).toContain("Max 8 × DJ on Track · Day 1 per order");
  });
});

describe("matchEntry", () => {
  /** One edit after another, as the picker does it: the picks and what was added automatically carry over. */
  const match = (tickets: Record<string, number>, passQty = 0, auto: Record<string, number> = {}, held: HeldEntry = NO_HELD_ENTRY, max = 8) =>
    matchEntry(tickets, festivalPick(d.ticketTypes, d.sessions, { tickets }, held, NOW).days, passQty, auto, () => max);

  it("entry follows an add-on's quantity up and down, and leaves with it", () => {
    const three = match({ [T.dj[1]]: 3 });
    expect(three).toEqual({ tickets: { [T.dj[1]]: 3, [T.entry[1]]: 3 }, auto: { [S2]: 3 } });
    expect(render({ tickets: three.tickets }).cart).toMatchObject({ ok: true, total: 3 * 150 + 3 * 100 });
    const two = match({ ...three.tickets, [T.dj[1]]: 2 }, 0, three.auto);
    expect(two.tickets).toEqual({ [T.dj[1]]: 2, [T.entry[1]]: 2 });
    expect(match({ ...two.tickets, [T.dj[1]]: 0 }, 0, two.auto).tickets).toEqual({});
  });

  it("different add-ons on a day share its entries: as many as the most-picked one", () => {
    expect(match({ [T.dj[0]]: 2, [T.movie[0]]: 3 }).tickets[T.entry[0]]).toBe(3);
  });

  it("the buyer's own entries stay when add-ons go", () => {
    const up = match({ [T.entry[0]]: 2, [T.dj[0]]: 3 });
    expect(up).toMatchObject({ tickets: { [T.entry[0]]: 3 }, auto: { [S1]: 1 } });
    expect(match({ ...up.tickets, [T.dj[0]]: 0 }, 0, up.auto).tickets).toEqual({ [T.entry[0]]: 2 });
  });

  it("passes count as people; days already held need nothing", () => {
    expect(match({ [T.dj[0]]: 3, [T.passTier1]: 1 }, 1).tickets[T.entry[0]]).toBe(2);
    expect(match({ [T.dj[0]]: 1, [T.passTier1]: 1 }, 1).tickets[T.entry[0]]).toBeUndefined();
    expect(match({ [T.dj[0]]: 3 }, 0, {}, { pass: false, entryDays: [S1] }).tickets).toEqual({ [T.dj[0]]: 3 });
  });

  /** Two Day 1 entries and one DJ already booked. */
  const HELD: HeldEntry = { pass: false, entryDays: [S1], counts: { passes: 0, entries: { [S1]: 2 }, addons: { [T.dj[0]]: 1 } } };

  it("held entry is counted, less the same add-ons already bought", () => {
    expect(match({ [T.dj[0]]: 1, [T.movie[0]]: 2 }, 0, {}, HELD).tickets[T.entry[0]]).toBeUndefined();
    expect(match({ [T.dj[0]]: 2 }, 0, {}, HELD).tickets[T.entry[0]]).toBe(1);
    expect(match({ [T.movie[0]]: 5 }, 0, {}, HELD).tickets[T.entry[0]]).toBe(3);
    const pass: HeldEntry = { pass: true, entryDays: [], counts: { passes: 1, entries: {}, addons: {} } };
    expect(match({ [T.dj[1]]: 3 }, 0, {}, pass).tickets[T.entry[1]]).toBe(2);
  });

  it("signing in later drops entry that came with add-ons but is already held; the buyer's own stays", () => {
    const signedOut = matchedDraft(d.ticketTypes, d.sessions, { tickets: { [T.movie[0]]: 2 } }, NO_HELD_ENTRY, NOW, 8);
    expect(signedOut).toEqual({ tickets: { [T.movie[0]]: 2, [T.entry[0]]: 2 }, autoEntry: { [S1]: 2 } });
    expect(matchedDraft(d.ticketTypes, d.sessions, signedOut, HELD, NOW, 8)).toEqual({ tickets: { [T.movie[0]]: 2 }, autoEntry: {} });
    const own = { tickets: { [T.movie[0]]: 2, [T.entry[0]]: 2 } };
    expect(matchedDraft(d.ticketTypes, d.sessions, own, HELD, NOW, 8).tickets).toEqual(own.tickets);
  });

  it("never more add-ons than people who can still get in", () => {
    expect(match({ [T.dj[0]]: 5 }, 1, {}, NO_HELD_ENTRY, 2).tickets).toEqual({ [T.dj[0]]: 3, [T.entry[0]]: 2 });
  });
});

describe("several pass products", () => {
  /** The demo plus an Event Membership: its own product (its own item key), sold beside the Season Pass tiers. */
  const MEMBER = "t_test_member";
  const withMembership = (): ListingDetail => {
    const tier1 = d.ticketTypes.find((t) => t.id === T.passTier1)!;
    const member = {
      ...tier1,
      id: MEMBER,
      name: "Event Membership",
      description: "",
      price: 10_000,
      qty: 9999,
      sold: 0,
      remaining: 9999,
      perOrderMax: 4,
      itemKey: "event-membership",
      includes: { entryAllDays: true, credits: [{ itemKey: "movie-night", label: "Movie Night", qty: 1 }, { itemKey: "go-karting", label: "Go-Karting ride", qty: 1 }], tags: ["vip"] },
    };
    return { ...d, ticketTypes: [...d.ticketTypes, member] };
  };

  it("shows each product once (the open Season Pass tier and the membership), with what each includes", () => {
    const dm = withMembership();
    const pick = festivalPick(dm.ticketTypes, dm.sessions, { tickets: {} }, NO_HELD_ENTRY, NOW);
    expect(pick.passes.map((p) => p.ticket.id)).toEqual([T.passTier1, MEMBER]);
    const { text } = render({ tickets: {} }, NO_HELD_ENTRY, dm);
    expect(text).toContain("Season Pass (first 100)");
    expect(text).toContain("Event Membership");
    expect(text).toContain("₹10,000");
    expect(text).toContain("VIP member");
    expect(text.match(/All 4 days ·/g)).toHaveLength(2); // tier 2 of the Season Pass isn't shown
    expect(text.match(/VIP member/g)).toHaveLength(1); // only the membership gives the tag
  });

  it("both products in one order: each priced on its own", () => {
    const dm = withMembership();
    const { text, cart } = render({ tickets: { [T.passTier1]: 1, [MEMBER]: 1 } }, NO_HELD_ENTRY, dm);
    expect(cart).toMatchObject({ ok: true, total: 500 + 10_000 });
    expect(cart.lines.map((l) => [l.ticketTypeId, l.qty])).toEqual([[T.passTier1, 1], [MEMBER, 1]]);
    expect(text).toMatch(/All days Season Pass \(first 100\) × 1 ₹500 Event Membership × 1 ₹10,000/);
  });
});
