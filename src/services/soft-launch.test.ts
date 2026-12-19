import { afterEach, describe, expect, it } from "vitest";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking } from "./bookings";

/** Before launch (SITE_MODE=coming-soon) only the events in SITE_OPEN_EVENTS can be booked, whatever the page shows. */
setupTestDb();
afterEach(() => {
  delete process.env.SITE_MODE;
  delete process.env.SITE_OPEN_EVENTS;
});

describe("soft launch", () => {
  it("holds only the listed events while the site is coming soon", async () => {
    const open = await makeListing({ tickets: [{ price: 500, qty: 10 }] });
    const closed = await makeListing({ tickets: [{ price: 500, qty: 10 }] });
    process.env.SITE_MODE = "coming-soon";
    process.env.SITE_OPEN_EVENTS = open.listing.slug;
    const u = await makeUser();
    const req = (l: typeof open) => ({ kind: "listing" as const, targetId: l.listing.id, tickets: [{ ticketTypeId: l.tickets[0].id, qty: 1 }], attendee: attendee() });
    await expect(holdBooking(u.id, req(closed))).rejects.toMatchObject({ status: 403, code: "not_on_sale" });
    await expect(holdBooking(u.id, req(open))).resolves.toMatchObject({ status: "held" });
    delete process.env.SITE_MODE;
    await expect(holdBooking((await makeUser()).id, req(closed))).resolves.toMatchObject({ status: "held" });
  });
});
