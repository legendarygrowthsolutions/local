import { beforeAll, describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { accountPhones, accountsToLook, bookingPhone, cardPhone, tagsByPhone, tagsOf, tagsText } from "./member-tags";

const NOW = new Date("2026-12-10T12:00:00+05:30");
setupTestDb(NOW);

const HOST = "h_mumbai_1";
const OTHER = "h_mumbai_3";
const tag = (hostId: string | null, phone: string, t: string) => repo.discounts.tags.add({ hostId, phone, tag: t, name: null, createdAt: NOW.toISOString() }, null);

beforeAll(async () => {
  await tag(HOST, "9811111111", "vip");
  await tag(HOST, "9811111111", "prime member");
  await tag(HOST, "9822222222", "staff");
  await tag(OTHER, "9833333333", "vip");
  await tag(null, "9811111111", "founder");
});

describe("tagsByPhone", () => {
  it("reads one organiser's tags once, as labels, sorted per phone", async () => {
    const tags = await tagsByPhone(HOST);
    expect(tags.get("9811111111")).toEqual(["Prime Member", "VIP"]);
    expect(tags.get("9822222222")).toEqual(["Staff"]);
    // Another organiser's tags and the platform's are not this organiser's.
    expect(tags.has("9833333333")).toBe(false);
    expect(tagsText(tags, "9811111111")).toBe("Prime Member, VIP");
  });

  it("matches any way the number was written, and is empty for none", async () => {
    const tags = await tagsByPhone(HOST);
    expect(tagsText(tags, "+91 98111 11111")).toBe("Prime Member, VIP");
    expect(tagsOf(tags, "09822222222")).toEqual(["Staff"]);
    expect(tagsText(tags, "9899999999")).toBe("");
    expect(tagsText(tags, null)).toBe("");
    expect(tagsText(tags, "walkin-abc")).toBe("");
  });

  it("platform tags: on their own, or added to an organiser's and marked", async () => {
    expect((await tagsByPhone(null)).get("9811111111")).toEqual(["Founder"]);
    expect((await tagsByPhone(HOST, { platform: true })).get("9811111111")).toEqual(["Founder (platform)", "Prime Member", "VIP"]);
  });
});

describe("whose number a row is", () => {
  it("bookings: the typed number, else the account's, never the shared walk-in account's", async () => {
    const riya = await makeUser({ phone: "9811111111" });
    const walkIn = await makeUser({ phone: `walkin-${Date.now()}` });
    const typed = { userId: walkIn.id, attendee: { name: "Sam", phone: "9822222222", answers: {} } };
    const noPhone = { userId: riya.id, attendee: { name: "Riya", phone: "", answers: {} } };
    const shared = { userId: walkIn.id, attendee: null };
    // Only bookings without a number of their own need their account read.
    expect(accountsToLook([typed, noPhone, shared]).sort()).toEqual([riya.id, walkIn.id].sort());
    const accounts = await accountPhones(accountsToLook([typed, noPhone, shared]));
    expect(accounts.get(riya.id)).toBe("9811111111");
    expect(accounts.has(walkIn.id)).toBe(false);
    expect(bookingPhone(typed, accounts)).toBe("9822222222");
    expect(bookingPhone(noPhone, accounts)).toBe("9811111111");
    expect(bookingPhone(shared, accounts)).toBeNull();
  });

  it("cards: the holder's number, else the account's, else the booking's", async () => {
    const riya = await makeUser({ phone: "9811111112" });
    const accounts = await accountPhones([riya.id]);
    const booking = { userId: "u_none", attendee: { name: "Sam", phone: "9822222222", answers: {} } };
    expect(cardPhone({ holderPhone: "9833333333", userId: riya.id }, accounts, booking)).toBe("9833333333");
    expect(cardPhone({ holderPhone: null, userId: riya.id }, accounts, booking)).toBe("9811111112");
    expect(cardPhone({ holderPhone: null, userId: null }, accounts, booking)).toBe("9822222222");
    expect(cardPhone(null, accounts, booking)).toBe("9822222222");
    expect(cardPhone({ holderPhone: null, userId: null }, accounts)).toBeNull();
  });
});
