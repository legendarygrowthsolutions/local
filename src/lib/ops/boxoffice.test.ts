import { describe, expect, it } from "vitest";
import type { OpsBookingView, OpsCardView, OpsEntitlementView } from "@/contracts/festival";
import { allPicks, cardCredits, dropBooking, clampPicks, classifyTap, creditPicks, guestRefusal, hasTag, holdings, issueTotal, linkReceiptLines, loadable, pickedCount, readQuery } from "./boxoffice";

const ent = (o: Partial<OpsEntitlementView> & Pick<OpsEntitlementView, "id" | "kind">): OpsEntitlementView => ({
  listingId: "l1", bookingId: "b1", userId: "u1", itemKey: o.kind === "entry" ? "entry" : "dj", label: o.kind === "entry" ? "Entry" : "DJ", sessionId: "s1", qty: 2, used: 0, source: "ticket", createdAt: "2026-12-01T00:00:00Z",
  remaining: 2, dayLabel: "Fri 19 Dec", validToday: true, ...o,
});

const guest = (o: Partial<OpsBookingView> = {}): OpsBookingView => ({
  id: "b1", code: "LCLABC123", bookingIds: ["b1"], name: "Asha", phone: "9876543210", status: "confirmed", memberTags: [], amountDue: 0, entryToday: null,
  entries: [ent({ id: "e1", kind: "entry" }), ent({ id: "e2", kind: "entry", sessionId: null, dayLabel: null, source: "pass", qty: 1, remaining: 1 })],
  addons: [ent({ id: "a1", kind: "addon" }), ent({ id: "a2", kind: "addon", qty: 1, used: 1, remaining: 0 })],
  cards: [], tickets: [], ...o,
});

const cardView = (o: { id?: string; status?: "active" | "blocked" | "replaced"; bookingId?: string | null; userId?: string | null; booking?: Partial<OpsBookingView> | null; credits?: OpsCardView["credits"] } = {}): OpsCardView => ({
  card: { id: o.id ?? "c1", listingId: "l1", uid: "AB12CD34", userId: o.userId === undefined ? "u9" : o.userId, bookingId: o.bookingId === undefined ? "b9" : o.bookingId, holderName: "Ravi", holderPhone: null, status: o.status ?? "active", issuedBy: "op", issuedBoothId: null, issuedAt: "2026-12-01T00:00:00Z", replacedById: null },
  cash: 0, credits: o.credits ?? [], recent: [], booking: o.booking === null ? null : guest({ id: "b9", bookingIds: ["b9"], name: "Ravi", ...(o.booking ?? {}) }), memberTags: [], linked: true,
});

describe("readQuery", () => {
  it("reads booking codes, scanned or typed", () => {
    expect(readQuery("LCLABC123")).toEqual({ by: "code", value: "LCLABC123" });
    expect(readQuery("local:lclabc123")).toEqual({ by: "code", value: "LCLABC123" });
  });
  it("reads mobile numbers with or without a country code", () => {
    expect(readQuery("98765 43210")).toEqual({ by: "phone", value: "9876543210" });
    expect(readQuery("+91 98765-43210")).toEqual({ by: "phone", value: "9876543210" });
    expect(readQuery("09876543210")).toEqual({ by: "phone", value: "9876543210" });
  });
  it("refuses anything else", () => {
    expect(readQuery("12345")).toBeNull();
    expect(readQuery("1234567890")).toBeNull();
    expect(readQuery("hello")).toBeNull();
  });
});

describe("guestRefusal", () => {
  it("serves confirmed and checked-in bookings only, saying why not", () => {
    expect(guestRefusal("confirmed")).toBeNull();
    expect(guestRefusal("checked_in")).toBeNull();
    expect(guestRefusal("cancelled")).toBe("This booking was cancelled");
    expect(guestRefusal("refunded")).toBe("This booking was cancelled");
    expect(guestRefusal("no_show")).toBe("This booking was marked as a no-show");
    expect(guestRefusal("held")).toBe("This booking isn't paid for yet");
  });
});

describe("holdings and loadable", () => {
  it("keeps entry on the QR in qr mode", () => {
    const h = holdings(guest(), "qr");
    expect(h.map((x) => [x.id, x.state])).toEqual([["e1", "on_qr"], ["e2", "on_qr"], ["a1", "to_card"], ["a2", "done"]]);
    expect(loadable(guest(), "qr").map((x) => x.id)).toEqual(["a1"]);
  });
  it("puts dated entry on the card in card and both modes, never an undated pass entry", () => {
    expect(loadable(guest(), "card").map((x) => x.id)).toEqual(["e1", "a1"]);
    expect(loadable(guest(), "both").map((x) => x.id)).toEqual(["e1", "a1"]);
    expect(holdings(guest(), "card").find((x) => x.id === "e2")?.state).toBe("on_qr");
  });
  it("is empty without a guest", () => {
    expect(holdings(null, "card")).toEqual([]);
  });
});

describe("picks", () => {
  const lines = [{ id: "e1", remaining: 3 }, { id: "a1", remaining: 1 }];
  it("defaults to everything on one card", () => {
    expect(allPicks(lines)).toEqual({ e1: 3, a1: 1 });
    expect(creditPicks(allPicks(lines), lines)).toEqual([{ entitlementId: "e1", qty: 3 }, { entitlementId: "a1", qty: 1 }]);
    expect(pickedCount(allPicks(lines), lines)).toBe(4);
  });
  it("sends only what was picked, capped at what is left", () => {
    expect(creditPicks({ e1: 2, a1: 0 }, lines)).toEqual([{ entitlementId: "e1", qty: 2 }]);
    expect(creditPicks({ e1: 9, gone: 4 }, lines)).toEqual([{ entitlementId: "e1", qty: 3 }]);
  });
  it("takes an unpaid booking's lines off the picks", () => {
    expect(dropBooking({ e1: 2, a1: 1 }, [{ id: "e1", bookingId: "b1" }, { id: "a1", bookingId: "b2" }], "b1")).toEqual({ e1: 0, a1: 1 });
  });
  it("clamps to a refreshed guest after part went on another card", () => {
    expect(clampPicks({ e1: 2, a1: 1, old: 1 }, [{ id: "e1", remaining: 1 }])).toEqual({ e1: 1 });
  });
});

describe("classifyTap", () => {
  const g = guest();
  it("a card not issued here is new", () => {
    expect(classifyTap("AB12", null, g)).toEqual({ kind: "new", uid: "AB12" });
  });
  it("a card of this guest is theirs", () => {
    expect(classifyTap("AB12", cardView({ booking: { id: "b1", bookingIds: ["b1"] } }), g).kind).toBe("own");
    expect(classifyTap("AB12", cardView({ id: "c7" }), guest({ cards: [{ id: "c7", uid: "AB12", status: "active", holderName: null, cash: 0 }] })).kind).toBe("own");
  });
  it("a card nobody is linked to can become theirs", () => {
    expect(classifyTap("AB12", cardView({ booking: null, bookingId: null, userId: null }), g).kind).toBe("own");
  });
  it("someone else's card is refused with their name", () => {
    expect(classifyTap("AB12", cardView(), g)).toMatchObject({ kind: "other", name: "Ravi" });
  });
  it("a blocked or replaced card can't be used", () => {
    expect(classifyTap("AB12", cardView({ status: "blocked", booking: { bookingIds: ["b1"] } }), g)).toMatchObject({ kind: "unusable", status: "blocked" });
    expect(classifyTap("AB12", cardView({ status: "replaced" }), g)).toMatchObject({ kind: "unusable", status: "replaced" });
  });
});

describe("money and receipts", () => {
  it("collects the fee and starting money, nothing when complimentary", () => {
    expect(issueTotal(50, 500, "cash")).toBe(550);
    expect(issueTotal(50, 0, "upi")).toBe(50);
    expect(issueTotal(50, 500, "complimentary")).toBe(0);
  });
  it("lists the fee, the money and what went on the card", () => {
    expect(linkReceiptLines({ fee: 50, topup: 200, loaded: [{ label: "Entry", dayLabel: "Fri", qty: 3 }, { label: "DJ", dayLabel: null, qty: 0 }], comp: false })).toEqual([
      { name: "Card fee", qty: 1, unitPrice: 50 },
      { name: "Added to card", qty: 1, unitPrice: 200 },
      { name: "Entry · Fri (on card)", qty: 3, unitPrice: 0 },
    ]);
    expect(linkReceiptLines({ fee: 50, topup: 0, loaded: [], comp: true })).toEqual([{ name: "Card fee", qty: 1, unitPrice: 0 }]);
  });
  it("matches tags by key against shown labels", () => {
    expect(hasTag(guest({ memberTags: ["VIP"] }), "vip")).toBe(true);
    expect(hasTag(guest({ memberTags: ["Prime Member"] }), "prime member")).toBe(true);
    expect(hasTag(guest(), "vip")).toBe(false);
  });
  it("shows entry credits first and hides empty ones", () => {
    const c = cardView({ credits: [
      { purse: "item:dj@s1", itemKey: "dj", label: "DJ", sessionId: "s1", dayLabel: "Fri", balance: 1, validToday: true },
      { purse: "item:x", itemKey: "x", label: "X", sessionId: null, dayLabel: null, balance: 0, validToday: true },
      { purse: "item:entry@s1", itemKey: "entry", label: "Entry", sessionId: "s1", dayLabel: "Fri", balance: 4, validToday: true, entry: true },
    ] });
    expect(cardCredits(c).map((x) => x.purse)).toEqual(["item:entry@s1", "item:dj@s1"]);
  });
});
