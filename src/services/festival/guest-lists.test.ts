import { beforeAll, describe, expect, it, vi } from "vitest";
import { FestivalSetupInputSchema, GuestListInputSchema, NO_PERKS, readGuestLines, type FestivalSetup, type User } from "@/contracts";
import { rootDb } from "@/db/client";
import { FESTIVAL_DEMO as D, seedFestivalDemo } from "@/db/seed/festival-demo";
import { bestDiscount } from "@/lib/discounts/engine";
import { festivalSaleItems } from "@/lib/festival/cart";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { resolveHostContext, type HostContext } from "../host";
import { ensureEntitlements } from "./entitlements";
import { addGuests, createGuestList, deleteGuestList, getGuestLists, removeGuest, updateGuestList } from "./guest-lists";
import { getFestivalSetup, saveFestivalSetup } from "./setup";

const NOW = new Date("2026-12-10T12:00:00+05:30");
vi.setSystemTime(NOW);
setupTestDb(NOW);

const L: string = D.listingId;
const [S1, S2] = D.sessionIds;

let owner: HostContext;
beforeAll(async () => {
  await seedFestivalDemo(rootDb());
  owner = (await resolveHostContext((await repo.users.byId(D.ownerUserId)) as User))!;
});

const err = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code: string; message: string });
const toInput = (s: FestivalSetup) =>
  FestivalSetupInputSchema.parse({ enabled: s.config.enabled, wallet: s.config.wallet, items: s.items.map((i) => ({ ...i, sold: undefined })), passes: s.passes.map((p) => ({ ...p, sold: undefined })) });

describe("readGuestLines", () => {
  it("reads a number anywhere on the line and the rest as the name; lines without a number come back", () => {
    expect(readGuestLines("98765 43210, Asha Rao\n+91 91234-56789\nRavi\n\nNeha\t9000000001\n98765 43210")).toEqual({
      people: [{ phone: "9876543210", name: "Asha Rao" }, { phone: "9123456789", name: null }, { phone: "9000000001", name: "Neha" }],
      bad: ["Ravi"],
    });
  });
});

describe("a title per day on an add-on", () => {
  it("goes into the ticket's name, so buyers pick the screening by film, and the setup keeps the item's own name", async () => {
    const input = toInput(await getFestivalSetup(owner, L));
    const movie = input.items.find((i) => i.itemKey === "movie-night")!;
    movie.days = movie.days.map((d, i) => ({ ...d, title: i === 0 ? "Inception" : i === 1 ? "Dune" : undefined }));
    const after = await saveFestivalSetup(owner, L, input);
    const item = after.items.find((i) => i.itemKey === "movie-night")!;
    expect(item.name).toBe("Movie Night");
    expect(item.days.slice(0, 3).map((d) => d.title)).toEqual(["Inception", "Dune", undefined]);
    const tickets = (await repo.listings.ticketTypes([L])).filter((t) => t.itemKey === "movie-night");
    expect(tickets.find((t) => t.sessionId === S1)).toMatchObject({ name: "Movie Night: Inception", dayTitle: "Inception" });
    expect(tickets.find((t) => t.sessionId === S2)).toMatchObject({ name: "Movie Night: Dune" });
    const onSale = festivalSaleItems(tickets, await repo.listings.sessions([L]), { channel: "online", now: NOW });
    expect(onSale.find((x) => x.ticket.sessionId === S1)!.ticket.name).toBe("Movie Night: Inception");
    // Saving again unchanged changes nothing; renaming the item keeps each day's film.
    const again = toInput(after);
    again.items.find((i) => i.itemKey === "movie-night")!.name = "Movies under the stars";
    await saveFestivalSetup(owner, L, again);
    expect((await repo.listings.ticketTypes([L])).find((t) => t.itemKey === "movie-night" && t.sessionId === S2)!.name).toBe("Movies under the stars: Dune");
  });
});

describe("guest lists", () => {
  const vip = GuestListInputSchema.parse({
    name: "Press",
    perks: { ...NO_PERKS, entryDays: [S1, S2], credits: [{ itemKey: "movie-night", sessionId: S1, qty: 2 }], ticketDiscount: { kind: "pct", value: 20, maxDiscount: null }, stallDiscount: { kind: "flat", value: 50, maxDiscount: null } },
  });

  it("a list gives everyone on it free entry, free add-ons and its discounts, by their number alone", async () => {
    const setup = await createGuestList(owner, L, vip);
    const list = setup.lists.find((l) => l.name === "Press")!;
    expect(list.tagLabel).toBe("Press");
    expect(await err(createGuestList(owner, L, vip))).toMatchObject({ status: 409 });

    const added = await addGuests(owner, L, list.id, { people: "9811122233, Asha Rao\n9811122244\nno number here" });
    expect(added).toMatchObject({ added: 2, already: 0, bad: ["no number here"] });
    const members = added.setup.lists.find((l) => l.id === list.id)!.members;
    expect(members.map((m) => [m.phone, m.name])).toEqual([["9811122233", "Asha Rao"], ["9811122244", null]]);

    // A complimentary booking holds the entry and add-ons; the gate and stalls read it like any other.
    const asha = members[0];
    const b = (await repo.bookings.byCode(asha.bookingCode!))!;
    expect(b).toMatchObject({ status: "confirmed", paymentMethod: "complimentary", price: { total: 0 }, attendee: { name: "Asha Rao", phone: "9811122233" } });
    expect((await repo.users.byId(b.userId))!.phone).toBe("9811122233");
    const ents = await ensureEntitlements(b.id);
    expect(ents.map((e) => [e.kind, e.itemKey, e.sessionId, e.qty])).toEqual([["entry", "entry", S1, 1], ["entry", "entry", S2, 1], ["addon", "movie-night", S1, 2]]);
    expect(asha.total).toBe(4);

    // The tag reaches the list's discounts, on this event only.
    expect((await repo.discounts.tags.forPhone("9811122233", D.hostId)).host).toContain("press");
    const rules = await repo.discounts.rules.forSale(D.hostId);
    expect(bestDiscount(rules, 1000, { target: "tickets", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toMatchObject({ amount: 200 });
    expect(bestDiscount(rules, 1000, { target: "stall", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toMatchObject({ amount: 50 });
    expect(bestDiscount(rules, 1000, { target: "tickets", listingId: "l_other", hostId: D.hostId, hostTags: ["press"] })).toBeNull();

    // Adding the same number again does nothing.
    expect(await addGuests(owner, L, list.id, { people: "9811122233" })).toMatchObject({ added: 0, already: 1 });
  });

  it("changing the discounts applies at once; switching the list off pauses them", async () => {
    const list = (await getGuestLists(owner, L)).lists.find((l) => l.name === "Press")!;
    await updateGuestList(owner, L, list.id, { ...vip, perks: { ...vip.perks, ticketDiscount: { kind: "pct", value: 50, maxDiscount: 300 }, stallDiscount: null } });
    let rules = await repo.discounts.rules.forSale(D.hostId);
    expect(bestDiscount(rules, 1000, { target: "tickets", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toMatchObject({ amount: 300 });
    expect(bestDiscount(rules, 1000, { target: "stall", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toBeNull();
    await updateGuestList(owner, L, list.id, { ...vip, active: false });
    rules = await repo.discounts.rules.forSale(D.hostId);
    expect(bestDiscount(rules, 1000, { target: "tickets", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toBeNull();
    await updateGuestList(owner, L, list.id, vip);
  });

  it("refuses perks the event doesn't have", async () => {
    expect(await err(createGuestList(owner, L, { ...vip, name: "Bad", perks: { ...NO_PERKS, entryDays: ["s_nope"] } }))).toMatchObject({ status: 400 });
    expect(await err(createGuestList(owner, L, { ...vip, name: "Bad", perks: { ...NO_PERKS, credits: [{ itemKey: "bungee", sessionId: S1, qty: 1 }] } }))).toMatchObject({ status: 400 });
  });

  it("taking someone off cancels what they haven't used and takes back the tag; deleting the list takes everyone off", async () => {
    const list = (await getGuestLists(owner, L)).lists.find((l) => l.name === "Press")!;
    const [asha, other] = list.members;
    const after = await removeGuest(owner, L, list.id, other.id);
    expect(after.lists.find((l) => l.id === list.id)!.members.map((m) => m.phone)).toEqual([asha.phone]);
    expect((await repo.bookings.byCode(other.bookingCode!))!.status).not.toBe("confirmed");
    expect((await repo.discounts.tags.forPhone(other.phone, D.hostId)).host).not.toContain("press");
    // Put back: a fresh complimentary booking.
    const back = await addGuests(owner, L, list.id, { people: other.phone });
    expect(back.added).toBe(1);
    expect(back.setup.lists.find((l) => l.id === list.id)!.members.find((m) => m.phone === other.phone)!.bookingCode).not.toBe(other.bookingCode);

    const gone = await deleteGuestList(owner, L, list.id);
    expect(gone.lists.some((l) => l.id === list.id)).toBe(false);
    expect((await repo.discounts.tags.forPhone(asha.phone, D.hostId)).host).not.toContain("press");
    expect(bestDiscount(await repo.discounts.rules.forSale(D.hostId), 1000, { target: "tickets", listingId: L, hostId: D.hostId, hostTags: ["press"] })).toBeNull();
  });

  it("is the organiser's alone", async () => {
    const stranger = await makeUser();
    expect(await resolveHostContext(stranger)).toBeNull();
    const other = (await resolveHostContext((await repo.users.byId("u_venue")) as User))!;
    expect(await err(getGuestLists(other, L))).toMatchObject({ status: 404 });
  });
});
