import { describe, expect, it } from "vitest";
import type { BroadcastInput } from "@/contracts";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking } from "./bookings";
import { flushNotifications } from "./notifications";
import { listInbox } from "./inbox";
import { listBroadcasts, previewAudience, sendBroadcast, sendTestBroadcast } from "./broadcasts";
import { toggleFollow, toggleSaved } from "./users";

setupTestDb();
process.env.DEV = "1";

const admin = () => makeUser({ role: "admin" });
const msg = (audience: BroadcastInput["audience"], kind: BroadcastInput["kind"] = "update"): BroadcastInput => ({ title: "Gates open at 5", body: "Bring ID.", href: "/me/bookings", kind, audience });

async function bookFree(userId: string, listingId: string, ticketId: string) {
  const b = await holdBooking(userId, { kind: "listing", targetId: listingId, tickets: [{ ticketTypeId: ticketId, qty: 1 }], attendee: attendee() });
  await flushNotifications();
  return b;
}

describe("admin broadcasts", () => {
  it("reaches only the people who booked the event, and logs the send", async () => {
    const a = await admin();
    const { listing, tickets } = await makeListing({ listing: { templateId: "tpl_rsvp" }, tickets: [{ price: 0, qty: 50 }] });
    const [u1, u2, outsider] = [await makeUser(), await makeUser(), await makeUser()];
    await bookFree(u1.id, listing.id, tickets[0].id);
    await bookFree(u2.id, listing.id, tickets[0].id);

    const audience = { type: "booked_listing", listingId: listing.id, upcomingOnly: false } as const;
    expect(await previewAudience(a, audience, "update")).toMatchObject({ total: 2, reach: 2, optedOut: 0, label: `Booked ${listing.title}` });

    const rec = await sendBroadcast(a, msg(audience));
    expect(rec.recipients).toBe(2);
    for (const u of [u1, u2]) {
      const item = (await listInbox(u.id)).items.find((i) => i.kind === "broadcast");
      expect(item).toMatchObject({ title: "Gates open at 5", body: "Bring ID.", href: "/me/bookings", read: false });
    }
    expect((await listInbox(outsider.id)).items).toEqual([]);

    const history = await listBroadcasts(a);
    expect(history[0]).toMatchObject({ id: rec.id, recipients: 2, audienceLabel: `Booked ${listing.title}`, sentBy: a.id, kind: "update" });
  });

  it("sends promos only to people with offers switched on", async () => {
    const a = await admin();
    const host = (await repo.hosts.byId("h_mumbai_5"))!;
    const on = await makeUser({ notifications: { whatsapp: true, email: true, offers: true } });
    const off = await makeUser();
    await toggleFollow(on.id, host.id);
    await toggleFollow(off.id, host.id);
    const audience = { type: "followers", hostId: host.id } as const;

    const update = await previewAudience(a, audience, "update");
    const promo = await previewAudience(a, audience, "promo");
    expect(promo.reach).toBe(update.reach - promo.optedOut);
    expect(promo.optedOut).toBeGreaterThanOrEqual(1);

    await sendBroadcast(a, msg(audience, "promo"));
    expect((await listInbox(on.id)).items.map((i) => i.kind)).toEqual(["promo"]);
    expect((await listInbox(off.id)).items).toEqual([]);
  });

  it("targets savers, interests and cities", async () => {
    const a = await admin();
    const { listing } = await makeListing();
    const saver = await makeUser();
    await toggleSaved(saver.id, listing.id);
    expect((await previewAudience(a, { type: "saved", itemId: listing.id }, "update")).reach).toBe(1);

    const fan = await makeUser({ interests: ["zz-test-interest"], cityId: "c_mumbai" });
    expect((await previewAudience(a, { type: "interest", category: "zz-test-interest", cityId: null }, "update")).reach).toBe(1);
    expect((await previewAudience(a, { type: "interest", category: "zz-test-interest", cityId: "c_pune" }, "update")).reach).toBe(0);
    await sendBroadcast(a, msg({ type: "interest", category: "zz-test-interest", cityId: "c_mumbai" }));
    expect((await listInbox(fan.id)).items).toHaveLength(1);
  });

  it("only counts upcoming bookings when asked", async () => {
    const a = await admin();
    const { listing, tickets } = await makeListing({ listing: { templateId: "tpl_rsvp" }, tickets: [{ price: 0, qty: 50 }] });
    const u = await makeUser();
    const b = await bookFree(u.id, listing.id, tickets[0].id);
    const audience = { type: "booked_listing", listingId: listing.id, upcomingOnly: true } as const;
    expect((await previewAudience(a, audience, "update")).reach).toBe(1);
    // The same booking, after it has started.
    expect((await previewAudience(a, audience, "update", new Date(Date.parse(b.startsAt) + 60_000))).reach).toBe(0);
  });

  it("refuses empty audiences, outside links and non-admins; a test goes only to the sender", async () => {
    const a = await admin();
    await expect(sendBroadcast(a, msg({ type: "saved", itemId: "nothing-saved-this" }))).rejects.toMatchObject({ code: "empty_audience" });
    await expect(sendBroadcast(a, { ...msg({ type: "all", cityId: null }), href: "https://evil.example" })).rejects.toThrow();
    await expect(sendBroadcast(a, { ...msg({ type: "all", cityId: null }), href: "//evil.example" })).rejects.toThrow();
    const user = await makeUser();
    await expect(sendBroadcast(user, msg({ type: "all", cityId: null }))).rejects.toMatchObject({ status: 403 });

    const before = (await listBroadcasts(a)).length;
    await sendTestBroadcast(a, msg({ type: "all", cityId: null }));
    expect((await listInbox(a.id)).items[0].title).toBe("[Test] Gates open at 5");
    expect((await listBroadcasts(a)).length).toBe(before);
  });
});
