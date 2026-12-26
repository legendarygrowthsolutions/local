import { describe, expect, it } from "vitest";
import type { OpsState } from "@/contracts/festival";
import { diffCart, heldFromGuest, menuThings, priceCart, priceSale, saleThings, setCartQty, settleCart, type PricedThing } from "./cart";

const menu = (over: Partial<Record<string, Partial<PricedThing>>> = {}): PricedThing[] =>
  [
    { id: "chai", name: "Chai", price: 20, max: 99 },
    { id: "samosa", name: "Samosa", price: 30, max: 99 },
    { id: "thali", name: "Thali", price: 250, max: 99 },
  ].map((t) => ({ ...t, ...(over[t.id] ?? {}) }));

function cartOf(picks: Record<string, number>, things = menu()) {
  let cart = { qty: {}, seen: {} } as ReturnType<typeof settleCart>;
  for (const [id, n] of Object.entries(picks)) cart = setCartQty(cart, things.find((t) => t.id === id)!, n);
  return cart;
}

describe("cart re-pricing", () => {
  it("reports nothing when the new state is the same", () => {
    const cart = cartOf({ chai: 2, thali: 1 });
    expect(diffCart(cart.seen, cart.qty, menu())).toEqual([]);
    expect(priceCart(cart.qty, menu()).total).toBe(290);
  });

  it("flags a price change old → new, and totals at the NEW price straight away", () => {
    const cart = cartOf({ chai: 2, thali: 1 });
    const fresh = menu({ thali: { price: 300 } });
    expect(diffCart(cart.seen, cart.qty, fresh)).toEqual([{ id: "thali", name: "Thali", kind: "price", oldPrice: 250, newPrice: 300, oldQty: 1, newQty: 1 }]);
    expect(priceCart(cart.qty, fresh).total).toBe(340);
  });

  it("ignores changes to things that aren't in the cart", () => {
    const cart = cartOf({ chai: 1 });
    expect(diffCart(cart.seen, cart.qty, menu({ thali: { price: 999 } }))).toEqual([]);
  });

  it("flags an item that was removed or switched off, and drops it from the total", () => {
    const cart = cartOf({ chai: 1, samosa: 2 });
    const fresh = menu().filter((t) => t.id !== "samosa");
    expect(diffCart(cart.seen, cart.qty, fresh)).toEqual([{ id: "samosa", name: "Samosa", kind: "gone", oldPrice: 30, newPrice: null, oldQty: 2, newQty: 0 }]);
    expect(priceCart(cart.qty, fresh).total).toBe(20);
    expect(diffCart(cart.seen, cart.qty, menu({ samosa: { max: 0 } }))[0].kind).toBe("gone");
  });

  it("flags stock running below the picked quantity", () => {
    const cart = cartOf({ chai: 5 });
    const fresh = menu({ chai: { max: 3 } });
    expect(diffCart(cart.seen, cart.qty, fresh)).toMatchObject([{ kind: "limited", oldQty: 5, newQty: 3 }]);
    expect(priceCart(cart.qty, fresh)).toMatchObject({ total: 60, count: 3 });
  });

  it("keeps the first-seen price across several polls until the operator confirms", () => {
    const cart = cartOf({ chai: 1 });
    const second = menu({ chai: { price: 25 } });
    const third = menu({ chai: { price: 30 } });
    // adding one more while the notice is up must not silently accept the new price
    const bumped = setCartQty(cart, second[0], 2);
    expect(diffCart(bumped.seen, bumped.qty, third)).toMatchObject([{ oldPrice: 20, newPrice: 30 }]);
    const settled = settleCart(bumped.qty, third);
    expect(diffCart(settled.seen, settled.qty, third)).toEqual([]);
    expect(settled.seen.chai.price).toBe(30);
  });

  it("clears the notice if the price goes back before it is confirmed", () => {
    const cart = cartOf({ chai: 1 });
    expect(diffCart(cart.seen, cart.qty, menu({ chai: { price: 25 } }))).toHaveLength(1);
    expect(diffCart(cart.seen, cart.qty, menu())).toEqual([]);
  });

  it("settling drops gone items and caps quantities", () => {
    const cart = cartOf({ chai: 5, samosa: 1 });
    const fresh = menu({ chai: { max: 2 } }).filter((t) => t.id !== "samosa");
    expect(settleCart(cart.qty, fresh)).toEqual({ qty: { chai: 2 }, seen: { chai: { name: "Chai", price: 20 } } });
  });

  it("setting a quantity to zero removes the thing", () => {
    const cart = setCartQty(cartOf({ chai: 1 }), menu()[0], 0);
    expect(cart).toEqual({ qty: {}, seen: {} });
  });
});

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;
const state: Pick<OpsState, "saleItems" | "sessions" | "listing" | "dayEndsMins"> = {
  dayEndsMins: 360,
  listing: { id: "l1", title: "Winter Fest", venueName: "Ground" },
  sessions: [
    { id: "s1", label: "Day 1", startsAt: `${day(10)}T10:30:00.000Z`, endsAt: `${day(10)}T17:30:00.000Z`, day: day(10) },
    { id: "s2", label: "Day 2", startsAt: `${day(11)}T10:30:00.000Z`, endsAt: `${day(11)}T17:30:00.000Z`, day: day(11) },
  ],
  saleItems: [
    { ticketTypeId: "e1", kind: "entry", itemKey: "entry", name: "Entry", sessionId: "s1", price: 150, remaining: 9999, includes: null },
    { ticketTypeId: "m1", kind: "addon", itemKey: "movie-night", name: "Movie Night", sessionId: "s1", price: 200, remaining: 4, includes: null },
    { ticketTypeId: "p1", kind: "pass", itemKey: "season-pass", name: "Season Pass", sessionId: null, price: 900, remaining: 10, includes: { entryAllDays: true, credits: [] } },
  ],
};
const now = new Date(`${day(10)}T11:00:00.000Z`);

describe("counter sale pricing", () => {
  it("prices with the counter prices in the state", () => {
    const r = priceSale(state, { e1: 2, m1: 1 }, null, now);
    expect(r.ok).toBe(true);
    expect(r.total).toBe(500);
  });

  it("refuses an add-on without entry for a walk-in, but allows it for a guest who holds that day", () => {
    expect(priceSale(state, { m1: 1 }, null, now).issues[0]?.code).toBe("addon_needs_entry");
    const guest = { entries: [{ sessionId: "s1" }] } as Parameters<typeof heldFromGuest>[0];
    expect(priceSale(state, { m1: 1 }, guest, now)).toMatchObject({ ok: true, total: 200 });
  });

  it("names sale things with their day and caps them at the stock left", () => {
    expect(saleThings(state).map((t) => [t.name, t.max])).toEqual([["Entry · Day 1", 50], ["Movie Night · Day 1", 4], ["Season Pass", 10]]);
  });

  it("re-prices a sale cart when the counter price moves", () => {
    let cart = { qty: {}, seen: {} } as ReturnType<typeof settleCart>;
    cart = setCartQty(cart, saleThings(state)[0], 2);
    const fresh = { ...state, saleItems: state.saleItems.map((i) => (i.ticketTypeId === "e1" ? { ...i, price: 180 } : i)) };
    expect(diffCart(cart.seen, cart.qty, saleThings(fresh))).toMatchObject([{ kind: "price", oldPrice: 150, newPrice: 180 }]);
    expect(priceSale(fresh, cart.qty, null, now).total).toBe(360);
  });
});

describe("menuThings", () => {
  it("lists active items in menu order", () => {
    const booth = { items: [{ id: "b", name: "B", price: 2, active: true, sort: 2 }, { id: "x", name: "X", price: 9, active: false, sort: 0 }, { id: "a", name: "A", price: 1, active: true, sort: 1 }] } as Parameters<typeof menuThings>[0];
    expect(menuThings(booth).map((t) => t.id)).toEqual(["a", "b"]);
    expect(menuThings(null)).toEqual([]);
  });
});
