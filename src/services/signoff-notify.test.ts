
import { afterEach, describe, expect, it, vi } from "vitest";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking } from "./bookings";
import { flushNotifications } from "./notifications";

setupTestDb();
process.env.DEV = "1"; // dummy SMS + test gateway

afterEach(() => vi.restoreAllMocks());

const SHARE = "tok_signoff_notify_private_0001";

describe("private venue-less booking notifications", () => {
  it("guest and host texts use the venue fallback, never a bare 'at .' or 'at :'", async () => {
    const u = await makeUser({ notifications: { whatsapp: true, email: true, offers: false } });
    const { listing, tickets } = await makeListing({
      listing: {
        templateId: "tpl_private_free",
        hostId: "h_mumbai_5",
        status: "live",
        visibility: "private",
        shareToken: SHARE,
        inviteOnly: false,
        venueName: null,
        areaId: null,
        address: null,
        lat: null,
        lng: null,
      } as never,
      tickets: [{ price: 0, qty: 50 }],
    });
    const b = await holdBooking(u.id, {
      kind: "listing",
      targetId: listing.id,
      tickets: [{ ticketTypeId: tickets[0].id, qty: 1 }],
      attendee: attendee(),
      shareToken: SHARE,
    } as never);
    expect(b.status).toBe("confirmed");
    await flushNotifications();

    const log = await repo.notifications.listByBooking(b.id);
    const guest = log.find((n) => n.audience === "guest" && n.kind === "guest_confirmed")!;
    const host = log.find((n) => n.audience === "host" && n.kind === "host_new_booking")!;
    expect(guest).toBeDefined();
    expect(host).toBeDefined();

    for (const body of [guest.body, host.body]) {
      expect(body).toContain("Venue to be shared");
      expect(body).not.toMatch(/ at \./);
      expect(body).not.toMatch(/at :/);
    }
  });
});
