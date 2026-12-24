import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { repo } from "@/repositories";
import { setupTestDb, makeUser } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { cancelBooking, getMyBooking, holdBooking, payBooking } from "./bookings";
import { directSeller } from "./seller";
import { renderBookingEmail } from "@/lib/providers/email";
import { handleRazorpayWebhook, startCheckout } from "./payments";
import { adminRefund } from "./admin";
import { ServiceError } from "./errors";
import { flushNotifications } from "./notifications";
import type { Host } from "@/contracts";
import { canPayOnline, connectGatewayAccount, gatewayAccountView, setGatewayAccountEnabled } from "./gateway-accounts";
import { adminPayouts, hostPayouts } from "./payouts";
import { resolveHostContext } from "./host";

setupTestDb();

const KEY = "rzp_test_key";
const SECRET = "rzp_test_secret";
const HOOK = "rzp_webhook_secret";
/** Every Razorpay account the fake knows: the platform's, plus hosts' own (added per test). */
const accounts = new Map<string, string>([[KEY, SECRET]]);
const sign = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

/** A tiny fake of the Razorpay API, driven through fetch. */
const gw = {
  orders: new Map<string, { amount: number; account: string }>(),
  payments: new Map<string, { id: string; order_id: string; amount: number; currency: string; status: string; method: string; fee?: number }>(),
  refunds: [] as { payment: string; amount: number; account?: string }[],
  failRefunds: false,
  calls: [] as string[],
};
let n = 0;
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  const path = url.replace("https://api.razorpay.com/v1", "");
  gw.calls.push(`${init.method} ${path}`);
  // Like Razorpay: the key pair names the account, and an account only sees its own orders and payments.
  const [account, secret] = Buffer.from(String((init.headers as Record<string, string>).authorization).replace("Basic ", ""), "base64").toString().split(":");
  if (accounts.get(account) !== secret) return new Response(JSON.stringify({ error: { description: "Authentication failed" } }), { status: 401 });
  gw.calls[gw.calls.length - 1] += account === KEY ? "" : ` as ${account}`;
  if (init.method === "GET" && path === "/payments?count=1") return new Response(JSON.stringify({ count: 0, items: [] }), { status: 200 });
  const body = init.body ? JSON.parse(String(init.body)) : {};
  const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
  if (init.method === "POST" && path === "/orders") {
    const id = `order_${++n}`;
    gw.orders.set(id, { amount: body.amount, account });
    return ok({ id, amount: body.amount, currency: body.currency, status: "created" });
  }
  const m = /^\/payments\/([^/]+)(\/capture|\/refund)?$/.exec(path);
  if (m) {
    const p = gw.payments.get(m[1]);
    if (!p || gw.orders.get(p.order_id)?.account !== account) return new Response(JSON.stringify({ error: { description: "not found" } }), { status: 404 });
    if (m[2] === "/capture") {
      p.status = "captured";
      return ok(p);
    }
    if (m[2] === "/refund") {
      if (gw.failRefunds) return new Response(JSON.stringify({ error: { description: "refund failed" } }), { status: 400 });
      gw.refunds.push({ payment: p.id, amount: body.amount, ...(account === KEY ? {} : { account }) });
      if (body.amount === p.amount) p.status = "refunded";
      return ok({ id: `rfnd_${gw.refunds.length}`, amount: body.amount, status: "processed" });
    }
    return ok(p);
  }
  return new Response("{}", { status: 404 });
});

/** What a guest's browser would do: pay in the Razorpay sheet, then hand us the signed result. */
function payInSheet(orderId: string, status: "authorized" | "captured" | "failed" = "authorized", amount?: number, secret = SECRET, fee?: number) {
  const id = `pay_${++n}`;
  gw.payments.set(id, { id, order_id: orderId, amount: amount ?? gw.orders.get(orderId)!.amount, currency: "INR", status, method: "upi", ...(fee === undefined ? {} : { fee }) });
  return { razorpayOrderId: orderId, razorpayPaymentId: id, razorpaySignature: sign(secret, `${orderId}|${id}`) };
}

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code };
    throw e;
  }
  return null;
}

async function heldBooking(price = 500) {
  const u = await makeUser();
  const { listing, tickets } = await makeListing({ tickets: [{ price, qty: 10 }] });
  const b = await holdBooking(u.id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 2 }], attendee: attendee() });
  return { u, b, listing, tickets };
}

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
  Object.assign(process.env, { PAYMENT_PROVIDER: "razorpay", RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: HOOK });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ["PAYMENT_PROVIDER", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) delete process.env[k];
});
beforeEach(() => {
  gw.refunds = [];
  gw.failRefunds = false;
  gw.calls = [];
});

describe("Razorpay checkout", () => {
  it("creates an order for exactly the hold total, then confirms a signed, captured payment", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    expect(order).toMatchObject({ keyId: KEY, amount: Math.round(b.price.total * 100), currency: "INR" });
    const r = await payBooking(u.id, b.id, payInSheet(order.orderId));
    expect(r.outcome).toBe("success");
    expect(gw.calls).toContain(`POST /payments/${r.booking.paymentRef}/capture`);
    expect((await repo.bookings.byId(b.id))!).toMatchObject({ status: "confirmed", paymentRef: r.booking.paymentRef });
    expect((await repo.payments.listByBooking(b.id)).map((p) => p.status)).toEqual(["success"]);
  });

  it("refuses another booking's order and a payment for the wrong amount", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);

    const other = await heldBooking();
    const otherOrder = await startCheckout(other.u.id, other.b.id);
    expect(await err(payBooking(u.id, b.id, payInSheet(otherOrder.orderId)))).toMatchObject({ status: 400, code: "payment_mismatch" });

    const cheap = payInSheet(order.orderId, "captured", 100);
    expect(await err(payBooking(u.id, b.id, cheap))).toMatchObject({ status: 400, code: "payment_mismatch" });
    // A made-up payment id with a made-up signature: Razorpay doesn't know it, so nothing is confirmed.
    const forged = { razorpayOrderId: order.orderId, razorpayPaymentId: "pay_forged", razorpaySignature: sign("wrong", "x") };
    expect(await err(payBooking(u.id, b.id, forged))).not.toBeNull();
    // Another order's real payment, re-signed for this order: Razorpay says it paid a different order.
    const stolen = payInSheet(otherOrder.orderId);
    expect(await err(payBooking(u.id, b.id, { ...stolen, razorpayOrderId: order.orderId, razorpaySignature: sign("wrong", "x") }))).toMatchObject({ status: 400, code: "payment_mismatch" });
    expect((await repo.bookings.byId(b.id))!.status).toBe("held");
  });

  it("a real payment whose checkout signature doesn't check out is still confirmed from Razorpay's own record", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    const paid = payInSheet(order.orderId, "captured", undefined, SECRET, 600);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await payBooking(u.id, b.id, { ...paid, razorpaySignature: sign("wrong", "x") });
    expect(r.outcome).toBe("success");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("signature mismatch"), expect.objectContaining({ bookingId: b.id }));
    warn.mockRestore();
    expect((await repo.bookings.byId(b.id))!).toMatchObject({ status: "confirmed", paymentRef: paid.razorpayPaymentId });
  });

  it("a declined payment keeps the hold for a retry", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    expect((await payBooking(u.id, b.id, payInSheet(order.orderId, "failed"))).outcome).toBe("failed");
    expect((await repo.bookings.byId(b.id))!.status).toBe("pending_payment");
    const retry = await startCheckout(u.id, b.id);
    expect((await payBooking(u.id, b.id, payInSheet(retry.orderId))).outcome).toBe("success");
  });

  it("the webhook confirms bookings when the guest never came back, and is idempotent", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    const paid = payInSheet(order.orderId, "captured");
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paid.razorpayPaymentId, order_id: order.orderId } } } });
    expect(await err(handleRazorpayWebhook(body, sign("nope", body)))).toMatchObject({ status: 401 });
    expect(await handleRazorpayWebhook(body, sign(HOOK, body))).toEqual({ outcome: "success" });
    expect(await handleRazorpayWebhook(body, sign(HOOK, body))).toEqual({ outcome: "success" });
    // …and the browser callback arriving late doesn't double-process either.
    expect((await payBooking(u.id, b.id, paid)).outcome).toBe("success");
    expect((await repo.payments.listByBooking(b.id)).filter((p) => p.status === "success")).toHaveLength(1);
    expect((await repo.bookings.byId(b.id))!.status).toBe("confirmed");
  });

  const lapse = (id: string) => repo.bookings.update(id, { holdExpiresAt: new Date(Date.now() - 1000).toISOString() });
  const captured = (paymentId: string, orderId: string) => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });

  it("opening the payment gives at least ten minutes to pay, but never more than thirty in all", async () => {
    const { u, b } = await heldBooking();
    const created = Date.parse(b.createdAt);
    const min = 60_000;
    // Keep the hold live against the real clock while the service is told a later time.
    const first = await startCheckout(u.id, b.id, new Date(created + 9 * min));
    expect(Date.parse(first.holdExpiresAt!)).toBe(created + 19 * min);
    const again = await startCheckout(u.id, b.id, new Date(created + 5 * min));
    expect(Date.parse(again.holdExpiresAt!)).toBe(created + 19 * min);
    const last = await startCheckout(u.id, b.id, new Date(created + 28 * min));
    expect(Date.parse(last.holdExpiresAt!)).toBe(created + 30 * min);
    expect((await repo.bookings.byId(b.id))!.holdExpiresAt).toBe(last.holdExpiresAt);
  });

  it("money that arrives after the hold expired still gets the tickets when they are free", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    await lapse(b.id);
    const paid = payInSheet(order.orderId, "captured");
    const r = await payBooking(u.id, b.id, paid);
    expect(r).toMatchObject({ outcome: "success", booking: { status: "confirmed", paymentRef: paid.razorpayPaymentId } });
    const body = captured(paid.razorpayPaymentId, order.orderId);
    expect(await handleRazorpayWebhook(body, sign(HOOK, body))).toEqual({ outcome: "success" });
    expect(gw.refunds).toEqual([]);
  });

  it("refunds a late payment in full, once, and tells the buyer when the tickets have gone", async () => {
    const { u, b, listing, tickets } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    await lapse(b.id);
    const other = await makeUser();
    // Nine of ten taken by someone else: the two paid for no longer fit.
    for (const qty of [5, 4]) {
      const h = await holdBooking((qty === 5 ? other : await makeUser()).id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty }], attendee: attendee() });
      await repo.bookings.update(h.id, { status: "confirmed", holdExpiresAt: null });
    }
    const paid = payInSheet(order.orderId, "captured");
    const body = captured(paid.razorpayPaymentId, order.orderId);
    expect(await handleRazorpayWebhook(body, sign(HOOK, body))).toEqual({ outcome: "refunded" });
    // The browser reports the same payment: same answer, no second refund.
    expect((await payBooking(u.id, b.id, paid)).outcome).toBe("refunded");
    expect(gw.refunds).toEqual([{ payment: paid.razorpayPaymentId, amount: Math.round(b.price.total * 100) }]);
    expect((await repo.bookings.byId(b.id))!.status).toBe("expired");
    await flushNotifications();
    const told = (await repo.notifications.listByBooking(b.id)).filter((x) => x.kind === "guest_payment_refunded");
    expect(told.length).toBeGreaterThan(0);
    expect(told[0].body).toContain("no ticket was booked");
    expect((await repo.inbox.listByUser(u.id)).filter((x) => x.kind === "guest_payment_refunded")).toHaveLength(1);
  });

  it("refunds a late payment when the buyer has already bought the same tickets again, or the event is off sale", async () => {
    const { u, b, listing, tickets } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    await lapse(b.id);
    await new Promise((r) => setTimeout(r, 5));
    const again = await holdBooking(u.id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 2 }], attendee: attendee() });
    const o2 = await startCheckout(u.id, again.id);
    expect((await payBooking(u.id, again.id, payInSheet(o2.orderId))).outcome).toBe("success");
    expect((await payBooking(u.id, b.id, payInSheet(order.orderId, "captured"))).outcome).toBe("refunded");

    const off = await heldBooking();
    const o3 = await startCheckout(off.u.id, off.b.id);
    await lapse(off.b.id);
    await repo.listings.update(off.listing.id, { status: "ended" });
    expect((await payBooking(off.u.id, off.b.id, payInSheet(o3.orderId, "captured"))).outcome).toBe("refunded");
    expect(gw.refunds).toHaveLength(2);
  });
});

describe("an account that passes Razorpay's fee on to the buyer", () => {
  it("confirms a payment of the order amount plus Razorpay's fee, and still refuses any other amount", async () => {
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    // ₹3 fee on top, as Razorpay reports it: amount = order + fee.
    const r = await payBooking(u.id, b.id, payInSheet(order.orderId, "captured", order.amount + 300, SECRET, 300));
    expect(r).toMatchObject({ outcome: "success", booking: { status: "confirmed" } });

    const other = await heldBooking();
    const o2 = await startCheckout(other.u.id, other.b.id);
    // More than the order with no fee to explain it, or a "fee" that doesn't add up: refused.
    expect(await err(payBooking(other.u.id, other.b.id, payInSheet(o2.orderId, "captured", o2.amount + 300)))).toMatchObject({ status: 400, code: "payment_mismatch" });
    expect(await err(payBooking(other.u.id, other.b.id, payInSheet(o2.orderId, "captured", o2.amount + 500, SECRET, 300)))).toMatchObject({ status: 400, code: "payment_mismatch" });
    expect((await repo.bookings.byId(other.b.id))!.status).not.toBe("confirmed");
  });
});

describe("refunds go back through the gateway", () => {
  async function paidBooking(daysAhead = 3) {
    void daysAhead;
    const { u, b } = await heldBooking();
    const order = await startCheckout(u.id, b.id);
    await payBooking(u.id, b.id, payInSheet(order.orderId));
    return { u, b: (await repo.bookings.byId(b.id))! };
  }

  it("a guest cancellation refunds the ticket value via Razorpay", async () => {
    const { u, b } = await paidBooking();
    const r = await cancelBooking(u.id, b.id);
    if (r.refundAmount > 0) {
      expect(gw.refunds).toEqual([{ payment: b.paymentRef, amount: Math.round(r.refundAmount * 100) }]);
      expect((await repo.payments.listByBooking(b.id)).some((p) => p.status === "refund" && p.amount === r.refundAmount)).toBe(true);
    }
    expect(["refunded", "cancelled"]).toContain(r.booking.status);
  });

  it("if the gateway refuses the refund, the booking stays confirmed", async () => {
    const { b } = await paidBooking();
    gw.failRefunds = true;
    expect(await err(adminRefund(b.id, 100))).toMatchObject({ status: 502 });
    expect((await repo.bookings.byId(b.id))!.status).toBe("confirmed");
    gw.failRefunds = false;
    await adminRefund(b.id, 100);
    expect((await repo.bookings.byId(b.id))!.status).toBe("refunded");
    expect(gw.refunds).toHaveLength(1);
  });

  it("two simultaneous cancellations refund once", async () => {
    const { b } = await paidBooking();
    const results = await Promise.allSettled([adminRefund(b.id, 100), adminRefund(b.id, 100)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(gw.refunds).toHaveLength(1);
  });
});

describe("a host's own Razorpay account", () => {
  let h = 0;
  const hook = (paymentId: string, orderId: string) => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: paymentId, order_id: orderId } } } });

  /** An approved host with a listing and their own Razorpay account connected. */
  async function connectedHost() {
    h++;
    const keyId = `rzp_test_vendor${h}`;
    const keySecret = `vendor_secret_${h}`;
    const webhookSecret = `vendor_hook_${h}`;
    accounts.set(keyId, keySecret);
    const admin = await makeUser({ role: "admin" });
    const owner = await makeUser();
    const host: Host = {
      id: `h_gw_${h}_${Date.now()}`, userId: owner.id, type: "organiser", mode: "marketplace", slug: `gw-host-${h}-${Date.now()}`, brandName: `Gateway Host ${h}`, cityId: "c_mumbai", bio: "", instagram: null,
      kycStatus: "verified", status: "approved", since: "2026", contactName: "Owner", contactPhone: owner.phone, email: null, website: null, gstin: null,
      expectedPerMonth: "", wantsPaid: true, documents: [], reviewNote: null, submittedAt: new Date().toISOString(),
    };
    await repo.hosts.insert(host);
    await repo.members.insert({ id: `hm_gw_${h}`, hostId: host.id, userId: owner.id, phone: owner.phone, name: owner.name, role: "owner", status: "active", invitedBy: null, createdAt: new Date().toISOString(), scope: null });
    const view = await connectGatewayAccount(admin, host.id, { keyId, keySecret, webhookSecret });
    const { listing, tickets } = await makeListing({ listing: { hostId: host.id }, tickets: [{ price: 500, qty: 10 }] });
    const hold = async () => {
      const u = await makeUser();
      const b = await holdBooking(u.id, { kind: "listing", targetId: listing.id, tickets: [{ ticketTypeId: tickets[0].id, qty: 2 }], attendee: attendee() });
      return { u, b };
    };
    return { admin, owner, host, keyId, keySecret, webhookSecret, view, token: view.webhookUrl!.split("/").pop()!, hold };
  }

  it("checks the keys with Razorpay, stores the secrets sealed, and never hands them back", async () => {
    const v = await connectedHost();
    expect(v.view).toMatchObject({ connected: true, enabled: true, inUse: true, keyId: v.keyId, mode: "test" });
    expect(JSON.stringify(v.view)).not.toContain(v.keySecret);
    expect(JSON.stringify(v.view)).not.toContain(v.webhookSecret);
    const row = (await repo.gatewayAccounts.get(v.host.id))!;
    expect(row.keySecretEnc).not.toContain(v.keySecret);
    expect(row.webhookSecretEnc).not.toContain(v.webhookSecret);

    const other = await connectedHost();
    expect(await err(connectGatewayAccount(v.admin, other.host.id, { keyId: "rzp_test_nobody", keySecret: "wrong-secret", webhookSecret: "hook-secret" }))).toMatchObject({ status: 400, code: "bad_keys" });
    expect(await err(connectGatewayAccount(v.admin, other.host.id, { keyId: "rzp_live_vendor", keySecret: "whatever-1", webhookSecret: "hook-secret" }))).toMatchObject({ status: 400, code: "mode_mismatch" });
    expect(await err(connectGatewayAccount(v.admin, other.host.id, { keyId: KEY, keySecret: SECRET, webhookSecret: "hook-secret" }))).toMatchObject({ status: 400, code: "own_key" });
    expect(await gatewayAccountView(other.host.id)).toMatchObject({ keyId: other.keyId });
  });

  it("guests pay into the host's account: order, signature, capture and refund all use the host's keys", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    expect(order.keyId).toBe(v.keyId);
    expect(gw.orders.get(order.orderId)!.account).toBe(v.keyId);

    const r = await payBooking(u.id, b.id, payInSheet(order.orderId, "authorized", undefined, v.keySecret));
    expect(r.outcome).toBe("success");
    expect(gw.calls).toContain(`POST /payments/${r.booking.paymentRef}/capture as ${v.keyId}`);
    expect((await repo.payments.listByBooking(b.id)).find((p) => p.status === "success")).toMatchObject({ gatewayHostId: v.host.id });

    await adminRefund(b.id, 100);
    expect((await repo.bookings.byId(b.id))!.status).toBe("refunded");
    expect(gw.refunds).toMatchObject([{ payment: r.booking.paymentRef, account: v.keyId }]);
    expect((await repo.payments.listByBooking(b.id)).find((p) => p.status === "refund")).toMatchObject({ gatewayHostId: v.host.id });
  });

  it("runs on hosts' own accounts alone when tonite has no keys of its own", async () => {
    const v = await connectedHost();
    const plain = await heldBooking();
    const saved = { id: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET, hook: process.env.RAZORPAY_WEBHOOK_SECRET };
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    try {
      expect(await canPayOnline(v.host.id)).toBe(true);
      expect(await canPayOnline("h_mumbai_1")).toBe(false);
      const { u, b } = await v.hold();
      const order = await startCheckout(u.id, b.id);
      expect(order.keyId).toBe(v.keyId);
      expect(order.name).toBe(v.host.brandName);
      const r = await payBooking(u.id, b.id, payInSheet(order.orderId, "captured", undefined, v.keySecret));
      expect(r).toMatchObject({ outcome: "success", booking: { status: "confirmed" } });
      // A host without an account: no checkout, a clear 503; tonite's own webhook URL answers 404.
      expect(await err(startCheckout(plain.u.id, plain.b.id))).toMatchObject({ status: 503, code: "payments_unavailable" });
      expect(await err(handleRazorpayWebhook(hook("pay_x", "order_x"), "sig"))).toMatchObject({ status: 404 });
    } finally {
      Object.assign(process.env, { RAZORPAY_KEY_ID: saved.id, RAZORPAY_KEY_SECRET: saved.secret, RAZORPAY_WEBHOOK_SECRET: saved.hook });
    }
  });

  it("names the host as the seller wherever money changes hands: checkout, the booking and its email", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    expect(await directSeller(v.host.id)).toBe(v.host.brandName);
    expect((await getMyBooking(u.id, b.id)).soldBy).toBe(v.host.brandName);
    const order = await startCheckout(u.id, b.id);
    expect(order.name).toBe(v.host.brandName);
    expect(order.description).toContain("booked on tonite");
    await payBooking(u.id, b.id, payInSheet(order.orderId, "authorized", undefined, v.keySecret));
    // Once paid, the account that took the money decides, even after the host is disconnected.
    await setGatewayAccountEnabled(v.admin, v.host.id, false);
    expect(await directSeller(v.host.id)).toBeNull();
    expect((await getMyBooking(u.id, b.id)).soldBy).toBe(v.host.brandName);
    const mail = await renderBookingEmail("guest_confirmed", { title: "Show", venue: "Hall", when: "Sat", code: b.code, seller: v.host.brandName }, "https://tonite.in/x");
    expect(mail.html).toContain(`Sold by`);
    expect(mail.html).toContain(v.host.brandName);

    // Paid through tonite's own account: tonite is the seller and nothing extra is shown.
    const plain = await heldBooking();
    expect((await startCheckout(plain.u.id, plain.b.id)).name).toBe("tonite");
    expect((await getMyBooking(plain.u.id, plain.b.id)).soldBy).toBeUndefined();
  });

  it("a host without their own account, or with it switched off, is paid through the platform's", async () => {
    const plain = await heldBooking();
    expect((await startCheckout(plain.u.id, plain.b.id)).keyId).toBe(KEY);

    const v = await connectedHost();
    await setGatewayAccountEnabled(v.admin, v.host.id, false);
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    expect(order.keyId).toBe(KEY);
    expect((await payBooking(u.id, b.id, payInSheet(order.orderId))).outcome).toBe("success");
    expect((await repo.payments.listByBooking(b.id))[0].gatewayHostId).toBeUndefined();
  });

  it("a payment taken before the host was disconnected is still refunded from the host's account", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    const r = await payBooking(u.id, b.id, payInSheet(order.orderId, "captured", undefined, v.keySecret));
    await setGatewayAccountEnabled(v.admin, v.host.id, false);
    expect((await gatewayAccountView(v.host.id)).inUse).toBe(false);
    await adminRefund(b.id, 100);
    expect(gw.refunds).toMatchObject([{ payment: r.booking.paymentRef, account: v.keyId }]);
  });

  it("an order opened on the host's account settles there even if the host is disconnected mid-checkout", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    await setGatewayAccountEnabled(v.admin, v.host.id, false);
    expect((await payBooking(u.id, b.id, payInSheet(order.orderId, "authorized", undefined, v.keySecret))).outcome).toBe("success");
  });

  it("each host has their own webhook: only their secret, and only their payments, are accepted", async () => {
    const v = await connectedHost();
    const w = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    const paid = payInSheet(order.orderId, "captured", undefined, v.keySecret);
    const body = hook(paid.razorpayPaymentId, order.orderId);

    expect(await err(handleRazorpayWebhook(body, sign(v.webhookSecret, body), "no-such-token-0123456789abcdef"))).toMatchObject({ status: 404 });
    // The platform's secret on the host's URL, and the host's secret on the platform's URL.
    expect(await err(handleRazorpayWebhook(body, sign(HOOK, body), v.token))).toMatchObject({ status: 401 });
    expect(await err(handleRazorpayWebhook(body, sign(v.webhookSecret, body)))).toMatchObject({ status: 401 });
    // Correctly signed, but by an account that didn't take this payment.
    expect(await handleRazorpayWebhook(body, sign(w.webhookSecret, body), w.token)).toEqual({ ignored: true });
    expect(await handleRazorpayWebhook(body, sign(HOOK, body))).toEqual({ ignored: true });
    expect((await repo.bookings.byId(b.id))!.status).toBe("held");
    // The host's other sales (not through tonite) arrive here too.
    const foreign = hook("pay_elsewhere", "order_elsewhere");
    expect(await handleRazorpayWebhook(foreign, sign(v.webhookSecret, foreign), v.token)).toEqual({ ignored: true });

    expect(await handleRazorpayWebhook(body, sign(v.webhookSecret, body), v.token)).toEqual({ outcome: "success" });
    expect((await repo.bookings.byId(b.id))!.status).toBe("confirmed");
  });

  it("a stored account that can't be used any more never breaks checkout: the platform takes the payment", async () => {
    // The secrets key changed since the keys were saved (e.g. the database was copied elsewhere).
    const v = await connectedHost();
    process.env.GATEWAY_SECRETS_KEY = "a-different-secrets-key-0123456789abcdef";
    try {
      const { u, b } = await v.hold();
      expect((await startCheckout(u.id, b.id)).keyId).toBe(KEY);
      expect(await gatewayAccountView(v.host.id)).toMatchObject({ connected: true, inUse: false });
    } finally {
      delete process.env.GATEWAY_SECRETS_KEY;
    }
    expect(await gatewayAccountView(v.host.id)).toMatchObject({ inUse: true });

    // The platform moved to live keys while the host is still on test keys.
    const w = await connectedHost();
    accounts.set("rzp_live_platform", SECRET);
    process.env.RAZORPAY_KEY_ID = "rzp_live_platform";
    try {
      const { u, b } = await w.hold();
      expect((await startCheckout(u.id, b.id)).keyId).toBe("rzp_live_platform");
      expect(await gatewayAccountView(w.host.id)).toMatchObject({ connected: true, inUse: false });
    } finally {
      process.env.RAZORPAY_KEY_ID = KEY;
    }
  });

  it("keys from a different Razorpay account are refused once the host has taken payments", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    await payBooking(u.id, b.id, payInSheet(order.orderId, "captured", undefined, v.keySecret));
    accounts.set("rzp_test_someoneelse", "someone_else_secret");
    expect(await err(connectGatewayAccount(v.admin, v.host.id, { keyId: "rzp_test_someoneelse", keySecret: "someone_else_secret", webhookSecret: "hook-secret" }))).toMatchObject({ status: 400, code: "different_account" });
    expect(await gatewayAccountView(v.host.id)).toMatchObject({ keyId: v.keyId, inUse: true });
  });

  it("replacing the keys keeps the same webhook URL", async () => {
    const v = await connectedHost();
    accounts.set("rzp_test_rotated", "rotated_secret");
    const next = await connectGatewayAccount(v.admin, v.host.id, { keyId: "rzp_test_rotated", keySecret: "rotated_secret", webhookSecret: "rotated_hook" });
    expect(next.webhookUrl).toBe(v.view.webhookUrl);
    expect(next.keyId).toBe("rzp_test_rotated");
  });

  it("bookings the host collected are left out of payouts, and the platform's fee shows as owed", async () => {
    const v = await connectedHost();
    const { u, b } = await v.hold();
    const order = await startCheckout(u.id, b.id);
    await payBooking(u.id, b.id, payInSheet(order.orderId, "captured", undefined, v.keySecret));

    const ctx = (await resolveHostContext((await repo.users.byId(v.owner.id))!, v.host.id))!;
    const mine = await hostPayouts(ctx);
    expect(mine.collectsDirectly).toBe(true);
    expect(mine.cycles.reduce((s, c) => s + c.bookings, 0)).toBe(0);

    const admin = await adminPayouts();
    expect(admin.due.filter((d) => d.hostId === v.host.id)).toEqual([]);
    const row = admin.direct.find((d) => d.hostId === v.host.id)!;
    expect(row).toMatchObject({ bookings: 1, collected: b.price.total });
    expect(row.owed).toBeCloseTo(b.price.convenienceFee + b.price.gstOnFee, 2);
  });
});

describe("configuration", () => {
  it("Razorpay without a webhook secret is treated as unconfigured", async () => {
    const { u, b } = await heldBooking();
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    expect(await err(startCheckout(u.id, b.id))).toMatchObject({ status: 503 });
    process.env.RAZORPAY_WEBHOOK_SECRET = HOOK;
  });
});

describe("DEV=1", () => {
  it("uses the simulated gateway instead of Razorpay", async () => {
    const { config } = await import("@/lib/config");
    expect(config.paymentProvider()).toBe("razorpay");
    process.env.DEV = "1";
    try {
      expect(config.paymentProvider()).toBe("test");
      const { u, b } = await heldBooking();
      expect((await payBooking(u.id, b.id, { method: "upi", outcome: "success" })).outcome).toBe("success");
      expect(gw.calls).toEqual([]); // nothing went to Razorpay
    } finally {
      delete process.env.DEV;
    }
  });
});
