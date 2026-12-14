import { describe, expect, it } from "vitest";
import type { OpsCardView, OpsEntitlementView, OpsUseCreditResult } from "@/contracts/festival";
import { describeOpsError, OpsApiError } from "./api";
import { creditLine, heldCredits, heldLine, loadableFor, scanPanel, tapRefusal, tapSuccess } from "./tap";

const err = (code: string, extra: Record<string, unknown> = {}, message = "") => new OpsApiError(409, code, message, extra);
const gate = { kind: "gate" as const, item: "Entry gate", todayLabel: "Day 1" };
const stall = { kind: "stall" as const, item: "Go-Karting", todayLabel: "Day 1" };

describe("no_credit in words", () => {
  it("speaks about today's entry at a gate", () => {
    expect(describeOpsError(err("no_credit", { gate: true, available: 0, asked: 2 }))).toBe("No entry for today on this card. Send the guest to the box office.");
    expect(describeOpsError(err("no_credit", { gate: true, available: 1, asked: 3 }))).toBe("Only 1 entry for today on this card: 3 asked for. Nobody was let in.");
  });
  it("speaks about the stall's credit at a stall", () => {
    expect(describeOpsError(err("no_credit", { gate: false, available: 0, asked: 1 }))).toBe("No credit for this stall on the card. The guest can buy one at the box office.");
    expect(describeOpsError(err("no_credit", { gate: false, available: 2, asked: 3 }))).toBe("Only 2 credits for this stall on the card: 3 asked for. Nothing was taken.");
    expect(describeOpsError(err("no_credit", { gate: false, available: 0, asked: 2, toBuy: 2, amount: 400, balance: 150 }))).toBe("No credit for this stall on the card. Buying 2 needs ₹400, the card has ₹150. Nothing was taken.");
  });
  it("keeps the server's words when it refused before counting", () => {
    expect(describeOpsError(err("no_credit", { available: 0 }, "The event isn't on today, so nobody can be let in"))).toBe("The event isn't on today, so nobody can be let in");
  });
  it("says what not_an_addon means now", () => {
    expect(describeOpsError(err("not_an_addon"))).toBe("That can't be put on a card at this event.");
  });
});

describe("tapRefusal", () => {
  it("tells the gate where to send the guest", () => {
    expect(tapRefusal(err("no_credit", { gate: true, available: 0, asked: 1 }), gate)).toEqual({ title: "No entry for today", sub: "This card has no entry for Day 1. Send the guest to the box office to buy one." });
    expect(tapRefusal(err("no_credit", { gate: true, available: 2, asked: 4 }), gate).title).toBe("Only 2 entries left today");
    expect(tapRefusal(err("no_credit", { available: 0 }), { ...gate, todayLabel: null }).title).toBe("Event not on today");
  });
  it("names the stall's item", () => {
    expect(tapRefusal(err("no_credit", { gate: false, available: 0, asked: 1 }), stall).title).toBe("No Go-Karting credit");
    expect(tapRefusal(err("no_credit", { gate: false, available: 1, asked: 2 }), stall).title).toBe("Only 1 credit for Go-Karting");
    expect(tapRefusal(err("no_credit", { gate: false, available: 0, asked: 1, toBuy: 1, amount: 200, balance: 50 }), stall).title).toBe("Not enough money for Go-Karting");
  });
  it("covers card problems", () => {
    expect(tapRefusal(err("card_not_found"), gate).title).toBe("Card not issued");
    expect(tapRefusal(err("card_blocked"), gate).title).toBe("Card blocked");
    expect(tapRefusal(err("card_replaced", { replacementUid: "AB12" }), stall)).toEqual({ title: "Card replaced", sub: "This card was replaced by card AB12. Ask for the new card." });
    expect(tapRefusal(err("conflict"), gate).title).toBe("Not let in");
  });
});

const credit = (o: Partial<OpsCardView["credits"][number]>): OpsCardView["credits"][number] => ({ purse: "item:x", itemKey: "x", label: "X", sessionId: null, dayLabel: null, balance: 1, validToday: true, ...o });
const result = (o: Partial<OpsUseCreditResult>): OpsUseCreditResult => ({ card: {} as OpsUseCreditResult["card"], cash: 0, credits: [], recent: [], booking: null, memberTags: [], linked: true, bought: null, ...o });

describe("tapSuccess", () => {
  it("reads as an entry at a gate", () => {
    expect(tapSuccess(result({ taken: { qty: 2, label: "Entry · Day 1", leftToday: 1 } }), gate, 2)).toEqual({ title: "Entry OK · 2 people · Day 1", left: "1 more entry on this card for today" });
    expect(tapSuccess(result({ taken: { qty: 1, label: "Entry · Day 1", leftToday: 0 } }), gate, 1)).toEqual({ title: "Entry OK · 1 person · Day 1", left: "No more entries on this card for today" });
  });
  it("falls back to the card's credits without `taken`", () => {
    const credits = [credit({ entry: true, balance: 3 }), credit({ entry: true, balance: 5, validToday: false }), credit({ itemKey: "kart", balance: 2 })];
    expect(tapSuccess(result({ credits }), gate, 1).left).toBe("3 more entries on this card for today");
    expect(tapSuccess(result({ credits }), { ...stall, itemKey: "kart" }, 1)).toEqual({ title: "1 × Go-Karting used", left: "2 credits left" });
  });
});

describe("credit lines", () => {
  it("marks entry apart from add-ons", () => {
    expect(creditLine({ entry: true, label: "General entry", dayLabel: "Day 2", balance: 3 })).toBe("Entry · Day 2 × 3");
    expect(creditLine({ label: "Go-Karting", dayLabel: null, balance: 1 })).toBe("1 × Go-Karting · any day");
    expect(heldLine({ kind: "entry", label: "General entry", dayLabel: "Day 2" })).toBe("Entry · Day 2");
    expect(heldLine({ kind: "addon", label: "DJ", dayLabel: "Day 1" })).toBe("DJ · Day 1");
    expect(heldCredits([credit({ label: "A" }), credit({ label: "B", balance: 0 }), credit({ label: "E", entry: true })]).map((c) => c.label)).toEqual(["E", "A"]);
  });
});

const ent = (o: Partial<OpsEntitlementView>): OpsEntitlementView => ({ id: "e", listingId: "l", bookingId: "b", userId: "u", kind: "entry", itemKey: "entry", label: "Entry", sessionId: "s1", qty: 1, used: 0, source: "ticket", createdAt: "", remaining: 1, dayLabel: "Day 1", validToday: true, ...o });

describe("loadableFor", () => {
  const guest = {
    entries: [ent({ id: "d1", sessionId: "s1" }), ent({ id: "d2", sessionId: "s2" }), ent({ id: "used", sessionId: "s2", remaining: 0 }), ent({ id: "pass", sessionId: null })],
    addons: [ent({ id: "kart", kind: "addon", sessionId: null }), ent({ id: "none", kind: "addon", remaining: 0 })],
  };
  it("is add-ons only when entry is scanned at the gate", () => {
    expect(loadableFor(guest, "qr").map((e) => e.id)).toEqual(["kart"]);
  });
  it("adds dated entries, first, when entry is on the card", () => {
    expect(loadableFor(guest, "card").map((e) => e.id)).toEqual(["d1", "d2", "kart"]);
    expect(loadableFor(guest, "both").map((e) => e.id)).toEqual(["d1", "d2", "kart"]);
  });
  it("is empty without a guest", () => {
    expect(loadableFor(null, "card")).toEqual([]);
  });
});

describe("scanPanel", () => {
  it("is unchanged when the gate scans QRs", () => {
    expect(scanPanel("ok", "qr")).toEqual({ tone: "ok", title: "OK to enter" });
    expect(scanPanel("used", "qr")).toEqual({ tone: "warn", title: "Already in" });
    expect(scanPanel("invalid", "qr").tone).toBe("bad");
  });
  it("never shows green when entry is on the card only", () => {
    expect(scanPanel("ok", "card")).toMatchObject({ tone: "warn", title: "Put entry on a card" });
    expect(scanPanel("used", "card").title).toBe("Nothing left to put on a card today");
    expect(scanPanel("no_entry_today", "card")).toEqual({ tone: "bad", title: "No entry for today" });
    expect(scanPanel("no_entry_today", "card", true)).toEqual({ tone: "warn", title: "Collect at the Box Office" });
    expect(scanPanel("no_entry_today", "qr", true).title).toBe("No entry for today");
  });
  it("keeps Admit's green with either", () => {
    expect(scanPanel("ok", "both")).toEqual({ tone: "ok", title: "OK to enter" });
    expect(scanPanel("used", "both").title).toBe("Already in or on a card");
  });
});
