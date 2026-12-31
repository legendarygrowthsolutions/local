import { createHmac } from "node:crypto";
import jsQR from "jsqr";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "@/contracts";
import { bookingTemplateVars } from "@/lib/providers/whatsapp-booking";
import { ticketQrWide } from "@/lib/ticket-qr";
import { repo } from "@/repositories";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking } from "./bookings";
import { setWhatsappConfirmations, whatsappConfirmationsOn } from "./listing-whatsapp";
import { flushNotifications, notifyBooking } from "./notifications";
import { handleWhatsAppWebhook } from "./whatsapp-webhook";

/** Booking confirmations on WhatsApp through Meta: only for events a superadmin switched on. */
setupTestDb();
const ENV = { OTP_PROVIDER: "apitxt", APITXT_AUTH_KEY: "k", OTP_WHATSAPP: "meta", META_WA_TOKEN: "tok", META_WA_PHONE_NUMBER_ID: "555", META_WA_APP_SECRET: "shh" };
let dev: string | undefined;
beforeEach(() => {
  dev = process.env.DEV;
  delete process.env.DEV;
  Object.assign(process.env, ENV);
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of Object.keys(ENV)) delete process.env[k];
  if (dev !== undefined) process.env.DEV = dev;
});

type Call = { url: string; init: RequestInit };
function meta(messages: () => Response = () => Response.json({ messages: [{ id: "wamid.1" }] })) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return String(url).endsWith("/media") ? Response.json({ id: "media-1" }) : messages();
  });
  return calls;
}
async function book(on: boolean, prefs = { whatsapp: true, email: false, offers: false }) {
  const u = await makeUser({ notifications: prefs });
  const { listing, tickets } = await makeListing({ listing: { templateId: "tpl_rsvp" }, tickets: [{ price: 0, qty: 50 }] });
  if (on) await setWhatsappConfirmations((await repo.users.byId("u_admin"))!, listing.id, true);
  const b = await holdBooking(u.id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 2 }], attendee: attendee() });
  await flushNotifications();
  const guest = (await repo.notifications.listByBooking(b.id)).find((n) => n.audience === "guest");
  return { b, guest, listing };
}

describe("WhatsApp booking confirmations", () => {
  it("sends the template with the ticket QR when the event has it on", async () => {
    const calls = meta();
    const { b, guest } = await book(true);
    expect(guest).toMatchObject({ kind: "guest_confirmed", channel: "whatsapp", provider: "meta", status: "sent", providerRef: "wamid.1", error: null });
    expect(calls.map((c) => c.url)).toEqual(["https://graph.facebook.com/v25.0/555/media", "https://graph.facebook.com/v25.0/555/messages"]);
    const form = calls[0].init.body as FormData;
    expect(form.get("messaging_product")).toBe("whatsapp");
    const { data, info } = await sharp(Buffer.from(await (form.get("file") as Blob).arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).toBe(`LOCAL:${b.code}`);
    const msg = JSON.parse(String(calls[1].init.body));
    expect(msg).toMatchObject({ to: `91${attendee().phone}`, type: "template", template: { name: "booking_confirmation", language: { code: "en" } } });
    const [header, text, ...rest] = msg.template.components;
    expect(rest).toEqual([]);
    expect(header).toEqual({ type: "header", parameters: [{ type: "image", image: { id: "media-1" } }] });
    expect(text.parameters).toHaveLength(7);
    expect(text.parameters[5].text).toBe("Free");
    expect(text.parameters[6].text).toBe(b.code);
    // Once per booking.
    expect(await notifyBooking(b.id, "confirmed", { actor: "guest" })).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("sends nothing when the event has it off, or the guest switched WhatsApp off", async () => {
    const calls = meta();
    expect((await book(false)).guest).toMatchObject({ status: "skipped", provider: "apitxt" });
    expect((await book(true, { whatsapp: false, email: false, offers: false })).guest).toMatchObject({ status: "skipped", channel: "sms" });
    expect(calls).toEqual([]);
  });

  it("can be switched on and off again, repeatedly", async () => {
    const { listing } = await makeListing({ tickets: [{ price: 0, qty: 5 }] });
    const admin = (await repo.users.byId("u_admin"))!;
    expect(await whatsappConfirmationsOn(listing.id)).toBe(false);
    for (const on of [true, true, false, false, true]) {
      await setWhatsappConfirmations(admin, listing.id, on);
      expect(await whatsappConfirmationsOn(listing.id)).toBe(on);
    }
    await expect(setWhatsappConfirmations(admin, "nope", true)).rejects.toMatchObject({ status: 404 });
  });

  it("doesn't tell guests a request is confirmed, or send one ticket for several bookings", async () => {
    const { b } = await book(true);
    meta();
    await repo.bookings.update(b.id, { status: "requested" });
    const log = await notifyBooking(b.id, "confirmed", { actor: "guest", dedupe: "again" });
    expect(log.find((n) => n.audience === "guest")).toMatchObject({ status: "skipped" });
    await repo.bookings.update(b.id, { status: "confirmed" });
    const bulk = await notifyBooking(b.id, "confirmed", { actor: "host", dedupe: "bulk", count: 3 });
    expect(bulk.find((n) => n.audience === "guest")).toMatchObject({ status: "skipped" });
  });

  it("records a refusal without breaking the booking", async () => {
    meta(() => Response.json({ error: { code: 132001, message: "Template name does not exist" } }, { status: 404 }));
    const { b, guest } = await book(true);
    expect(guest).toMatchObject({ status: "failed", provider: "meta" });
    expect(guest!.error).toContain("132001");
    expect((await repo.bookings.byId(b.id))!.status).toBe("confirmed");
  });

  it("marks the message failed when Meta reports it later", async () => {
    meta(() => Response.json({ messages: [{ id: "wamid.late" }] }));
    const { b } = await book(true);
    const raw = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.late", status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] }] } }] }] });
    const sig = "sha256=" + createHmac("sha256", ENV.META_WA_APP_SECRET).update(raw).digest("hex");
    expect((await handleWhatsAppWebhook(raw, sig)).handled).toEqual({ "wamid.late": "booking_failed" });
    expect((await repo.notifications.listByBooking(b.id)).find((n) => n.audience === "guest")).toMatchObject({ status: "failed", error: "131026 Message undeliverable" });
  });

  it("never gives Meta an empty or multi-line variable, and says what was paid", () => {
    const b = {
      title: "Kite\n Carnival    2.0", venueName: "", code: "TN4K7Q", startsAt: new Date().toISOString(), attendee: { ...attendee(), name: " " },
      items: [{ qty: 2, label: "General Access" }, { qty: 1, label: "Full Day Pass" }], price: { total: 1498 }, amountDue: 0, paymentMethod: "online",
    } as unknown as Booking;
    const v = bookingTemplateVars(b, null);
    expect(v).toHaveLength(7);
    expect(v.every((x) => x.trim() && !/[\n\t]| {4}/.test(x))).toBe(true);
    expect([v[0], v[1], v[3], v[4], v[5]]).toEqual(["there", "Kite Carnival 2.0", "To be announced", "2 × General Access, 1 × Full Day Pass", "₹1,498 paid"]);
    expect(v[2]).not.toMatch(/today/i);
    expect(bookingTemplateVars({ ...b, amountDue: 498 })[5]).toBe("₹1,000 paid, ₹498 due at the venue");
    expect(bookingTemplateVars({ ...b, amountDue: 1498 })[5]).toBe("₹1,498 due at the venue");
    expect(bookingTemplateVars({ ...b, paymentMethod: "complimentary" })[5]).toBe("Free");
  });

  it("draws a QR that still scans at phone size with the icon on it", async () => {
    for (const code of ["TN4K7Q", "LCLABC123", "X9P2M4R8"]) {
      const { data, info } = await sharp(await ticketQrWide(code)).resize(400).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      expect(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data).toBe(`LOCAL:${code}`);
    }
  });
});
