import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ListingDetail } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { NO_HELD_ENTRY, type HeldEntry } from "@/lib/festival/cart";
import { getListingDetailById } from "@/services/discover";
import { setupTestDb } from "@/test/db";
import { festivalCart, festivalPick } from "./festival-format";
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
function render(draft: { people?: number; days?: string[]; tickets: Record<string, number> }, held: HeldEntry = NO_HELD_ENTRY, detail: ListingDetail = d) {
  const d = detail;
  const pick = festivalPick(d.ticketTypes, d.sessions, draft, held, NOW);
  const cart = festivalCart(d.ticketTypes, d.sessions, pick, { now: NOW, maxPerType: d.template.rules.maxPerOrder, held });
  const html =
    renderToString(createElement(FestivalSelect, { d, draft, patch: () => {}, pick, cart, held, signedIn: true, policy: "Free cancellation up to 72 hours before the start." })) +
    "<hr>" +
    renderToString(createElement(FestivalBreakdown, { pick, cart }));
  const text = html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  return { text, cart };
}

describe("FestivalSelect renders", () => {
  it("an empty draft: the pass on sale, one person, four days with entry prices, nothing opened", () => {
    const { text } = render({ tickets: {} });
    expect(text).toContain("Season Pass (first 100)");
    expect(text).toContain("₹500");
    expect(text).toContain("Entry on all 4 days");
    expect(text).toContain("1 × Movie Night");
    expect(text).toContain("Only 100 left at this price");
    expect(text).not.toContain("Entry on all 4 days Entry on all 4 days"); // tier 2 isn't shown
    expect(text).toContain("How many people?");
    expect(text).toContain("Select all days");
    expect(text).toContain("Day 1 Wed 23 Dec Entry ₹100");
    expect(text).toContain("Day 4 Sat 26 Dec Entry ₹100");
    expect(text).toContain("Pick one or more days above");
    expect(text).not.toContain("DJ on Track");
  });

  it("two people, two days with add-ons: entry is included per day, add-ons priced per day, grouped summary", () => {
    const { text, cart } = render({ people: 2, days: [S1, D.sessionIds[3]], tickets: { [T.dj[0]]: 1, [T.movie[3]]: 2 } });
    expect(cart).toMatchObject({ ok: true, total: 200 + 150 + 200 + 500 });
    expect(text).toContain("Entry × 2 ₹100 per person ₹200");
    expect(text).toContain("DJ on Track");
    expect(text).toContain("₹150 each");
    expect(text).toContain("₹300 each"); // DJ on Day 4 costs more
    expect(text).toContain("Add for all 2");
    expect(text).toContain("Go-Karting ride");
    expect(text).toContain("Buy at the venue");
    // Summary, grouped by day.
    expect(text).toMatch(/Day 1 · Wed, 23 Dec Entry × 2 ₹200 DJ on Track × 1 ₹150/);
    expect(text).toMatch(/Day 4 · Sat, 26 Dec Entry × 2 ₹200 Movie Night × 2 ₹500/);
  });

  it("passes for everyone: day entry is included, not charged", () => {
    const { text, cart } = render({ people: 2, days: [S2], tickets: { [T.passTier1]: 2, [T.dj[1]]: 2 } });
    expect(cart).toMatchObject({ ok: true, total: 1000 + 300 });
    expect(cart.lines.some((l) => l.kind === "entry")).toBe(false);
    expect(text).toContain("All 2 covered by passes: no day entry to pay");
    expect(text).toContain("Included with pass");
    expect(text).toContain("Entry × 2 Included with pass ₹0");
    expect(text).toMatch(/Day 2 · Thu, 24 Dec Entry × 2 with pass DJ on Track × 2 ₹300/);
    expect(text).toMatch(/All days Season Pass \(first 100\) × 2 ₹1,000/);
  });

  it("one pass among three people: the other two pay day entry", () => {
    const { text, cart } = render({ people: 3, days: [S1], tickets: { [T.passTier1]: 1 } });
    expect(cart).toMatchObject({ ok: true, total: 500 + 200 });
    expect(text).toContain("1 with a pass · 2 pay day entry");
    expect(text).toContain("Entry × 1 Included with pass ₹0");
    expect(text).toContain("Entry × 2 ₹100 per person without a pass ₹200");
  });

  it("someone who already holds Day 1 entry: says so and offers add-ons only for that day", () => {
    const { text, cart } = render({ people: 1, days: [S1], tickets: { [T.movie[0]]: 1 } }, { pass: false, entryDays: [S1] });
    expect(cart).toMatchObject({ ok: true, total: 250 });
    expect(text).toContain("You already have entry for Day 1.");
    expect(text).toContain("You have entry");
    expect(text).toContain("You already have entry for this day");
    expect(text).toContain("Bringing someone else?");
    expect(text).toMatch(/Day 1 · Wed, 23 Dec Entry already booked Movie Night × 1 ₹250/);
  });

  it("shows a cart problem next to the line it is about", () => {
    const { text, cart } = render({ people: 1, days: [S1], tickets: { [T.dj[0]]: 9 } });
    expect(cart.ok).toBe(false);
    expect(text).toContain("Max 8 × DJ on Track · Day 1 per order");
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
    expect(text.match(/Entry on all 4 days/g)).toHaveLength(2); // tier 2 of the Season Pass isn't shown
    expect(text.match(/VIP member/g)).toHaveLength(1); // only the membership gives the tag
  });

  it("both products in one order: each priced on its own, everyone covered", () => {
    const dm = withMembership();
    const { text, cart } = render({ people: 2, tickets: { [T.passTier1]: 1, [MEMBER]: 1 } }, NO_HELD_ENTRY, dm);
    expect(cart).toMatchObject({ ok: true, total: 500 + 10_000 });
    expect(cart.lines.map((l) => [l.ticketTypeId, l.qty])).toEqual([[T.passTier1, 1], [MEMBER, 1]]);
    expect(text).toContain("All 2 covered by passes: no day entry to pay");
    expect(text).toMatch(/All days Season Pass \(first 100\) × 1 ₹500 Event Membership × 1 ₹10,000/);
  });
});
