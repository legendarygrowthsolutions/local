import "server-only";
import type { Booking } from "@/contracts";
import { repo } from "@/repositories";
import type { PaymentRecord } from "@/repositories/types";
import { config } from "@/lib/config";
import { SITE_NAME } from "@/lib/utils";
import { newId, randomCode } from "@/lib/crypto";
import { gatewayForHost, gatewayForPayment, gatewayForWebhookToken } from "./gateway-accounts";
import { fromPaise, toPaise } from "@/db/mappers";
import { badRequest, conflict, notFound, ServiceError } from "./errors";
import { rateLimit } from "./rate-limit";
import { assertCouponUsable } from "./coupons";
import { assertDiscountStillValid } from "./discounts";
import { queueNotification } from "./notifications";
import { ensureEntitlements } from "./festival";
import { whyNotRevivable } from "./late-payment";

const HOLDING: Booking["status"][] = ["held", "pending_payment"];

/** Opening the payment window gives the buyer at least this long to finish paying… */
const PAY_WINDOW_MS = 10 * 60_000;
/** …but reopening it can't keep unpaid seats off sale for longer than this in all. */
const MAX_HOLD_MS = 30 * 60_000;

/** Push an unpaid hold's end out so there is time to pay. Never shortens it. */
async function extendHold(userId: string, id: string, now: Date) {
  return repo.transaction(async () => {
    const b = await ownHold(userId, id, now);
    const current = b.holdExpiresAt ? Date.parse(b.holdExpiresAt) : 0;
    const until = Math.max(current, Math.min(now.getTime() + PAY_WINDOW_MS, Date.parse(b.createdAt) + MAX_HOLD_MS));
    return until > current ? (await repo.bookings.update(id, { holdExpiresAt: new Date(until).toISOString() }))! : b;
  });
}

async function ownHold(userId: string, id: string, now: Date) {
  const b = await repo.bookings.byId(id);
  if (!b || b.userId !== userId) throw notFound("Booking not found");
  if (b.status === "expired") throw new ServiceError(410, "hold_expired", "Your hold expired. Please pick your tickets again.");
  if (!HOLDING.includes(b.status)) throw conflict("This booking can't be paid for");
  if (b.couponCode) {
    const coupon = await repo.coupons.byCode(b.couponCode);
    if (coupon) await assertCouponUsable(userId, coupon, b.price.subtotal, { bookingId: b.id, now, cityId: b.cityId });
  }
  await assertDiscountStillValid(userId, b);
  return b;
}

/** The host a booking's money belongs to (through its listing or venue). */
async function hostOfBooking(b: Booking) {
  if (b.listingId) return (await repo.listings.byId(b.listingId))?.hostId ?? null;
  if (b.venueId) return (await repo.venues.byId(b.venueId))?.hostId ?? null;
  return null;
}

/**
 * Razorpay step 1: create a gateway order for exactly this hold's total and hand the browser what
 * Checkout needs. Nothing about the amount comes from the client.
 *
 * The order is created in the host's own Razorpay account when they have one connected, otherwise in
 * the platform's. Which one is recorded on the payment, and every later step uses that same account.
 */
export async function startCheckout(userId: string, id: string, now = new Date()) {
  if (config.paymentProvider() !== "razorpay") throw new ServiceError(503, "payments_unavailable", "Payments aren't available right now. Please try again later.");
  await rateLimit(`checkout:${userId}`, 20, 10 * 60_000, "Too many payment attempts. Please wait a few minutes.", now);
  const held = await ownHold(userId, id, now);
  if (held.price.total <= 0) throw conflict("This booking is free; there's nothing to pay");
  const { client, gatewayHostId } = await gatewayForHost(await hostOfBooking(held));
  const b = await extendHold(userId, id, now);
  const amount = toPaise(b.price.total);
  const order = await client.createOrder({ amount, receipt: b.code, notes: { bookingId: b.id, code: b.code } });
  if (order.amount !== amount || order.currency !== "INR") throw new ServiceError(502, "gateway_error", "The payment gateway returned an unexpected amount.");
  await repo.payments.insert({ id: newId("pay"), bookingId: b.id, provider: "razorpay", method: "checkout", status: "created", amount: b.price.total, ref: "", orderId: order.id, gatewayHostId, createdAt: now.toISOString() });
  const user = await repo.users.byId(userId);
  return {
    provider: "razorpay" as const,
    keyId: client.keyId,
    orderId: order.id,
    amount,
    currency: "INR",
    holdExpiresAt: b.holdExpiresAt,
    // Paid into the host's own Razorpay account: Checkout names the host, who is the seller (./seller.ts).
    name: gatewayHostId ? ((await repo.hosts.byId(gatewayHostId))?.brandName ?? SITE_NAME) : SITE_NAME,
    description: (gatewayHostId ? `${b.title} · booked on ${SITE_NAME}` : b.title).slice(0, 120),
    prefill: { contact: user ? `+91${user.phone}` : undefined, name: user?.name ?? undefined },
  };
}

/** Razorpay step 2: the browser hands back the signed result of Checkout. */
export async function confirmCheckout(userId: string, id: string, r: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }, now = new Date()) {
  if (config.paymentProvider() !== "razorpay") throw new ServiceError(503, "payments_unavailable", "Payments aren't available right now. Please try again later.");
  const rec = await repo.payments.byOrderId(r.razorpayOrderId);
  const b = await repo.bookings.byId(id);
  if (!rec || rec.bookingId !== id || !b || b.userId !== userId) throw badRequest("That payment doesn't belong to this booking", "payment_mismatch");
  // Signed with the key secret of whichever account created the order.
  const client = await gatewayForPayment(rec);
  // The signature is a shortcut, not the proof: settle() asks Razorpay itself, with this account's keys, whether this
  // payment was made for this very order and for its amount, and confirms nothing otherwise. So a signature that
  // doesn't check out (seen live with an account that passes Razorpay's fee on to the buyer) is logged and settled
  // the same way, rather than telling a buyer who has paid that their payment couldn't be verified.
  if (!client.verifyCheckout(r.razorpayOrderId, r.razorpayPaymentId, r.razorpaySignature)) {
    console.warn("[razorpay] checkout signature mismatch; settling from the gateway", { bookingId: id, orderId: r.razorpayOrderId, paymentId: r.razorpayPaymentId, signatureLength: r.razorpaySignature.length });
  }
  return settle(rec, r.razorpayPaymentId, now);
}

/**
 * Settle a gateway payment against its booking. Shared by the checkout callback and the webhook, so
 * it's idempotent. The gateway is asked for the payment's real state (never trusting the client),
 * authorised payments are captured, and money that arrives after the hold ran out still gets its
 * tickets if they are free. Only when they aren't is it refunded, and the buyer told.
 */
export async function settle(rec: PaymentRecord, paymentId: string, now = new Date()): Promise<{ outcome: "success" | "failed" | "refunded"; booking: Booking }> {
  const razorpay = await gatewayForPayment(rec);
  const p = await razorpay.fetchPayment(paymentId);
  // The payment must be for this order and pay exactly its amount. An account set to pass Razorpay's fee on to the
  // buyer charges the order amount plus that fee (e.g. ₹118 + ₹3 = ₹121), which Razorpay reports as `fee`.
  const expected = toPaise(rec.amount);
  const fee = typeof p.fee === "number" && p.fee > 0 && p.fee < p.amount ? p.fee : 0;
  const paysOrder = p.amount === expected || p.amount - fee === expected;
  if (p.order_id !== rec.orderId || !paysOrder || p.currency !== "INR") throw badRequest("That payment doesn't match this booking", "payment_mismatch");

  if (p.status === "failed") {
    await repo.transaction(async () => {
      if (rec.status === "created") await repo.payments.update(rec.id, { status: "failed", ref: p.id, method: p.method ?? "checkout" });
      const b = await repo.bookings.byId(rec.bookingId);
      if (b?.status === "held") await repo.bookings.update(b.id, { status: "pending_payment" });
    });
    return { outcome: "failed", booking: (await repo.bookings.byId(rec.bookingId))! };
  }
  // Already returned in full by an earlier call for this same payment (the webhook and the browser both report it).
  if (p.status === "refunded" && rec.ref === p.id) return { outcome: "refunded", booking: (await repo.bookings.byId(rec.bookingId))! };
  if (p.status === "authorized") await razorpay.capture(p.id, p.amount);
  else if (p.status !== "captured") throw conflict("That payment hasn't completed yet");

  const result = await repo.transaction(async () => {
    const b = (await repo.bookings.byId(rec.bookingId))!;
    if (b.paymentRef === p.id) return { outcome: "success" as const, booking: b, refund: false };
    await repo.payments.update(rec.id, { status: "success", ref: p.id, method: p.method ?? "checkout" });
    const lost = HOLDING.includes(b.status) ? null : await whyNotRevivable(b, now);
    if (!lost) {
      if (!HOLDING.includes(b.status)) console.info("[razorpay] paid after the hold ran out; tickets still free, confirming", { bookingId: b.id, paymentId: p.id });
      const booking = (await repo.bookings.update(b.id, { status: "confirmed", holdExpiresAt: null, paymentRef: p.id, paymentMethod: "online" }))!;
      return { outcome: "success" as const, booking, refund: false, fresh: true };
    }
    console.warn("[razorpay] paid too late, refunding", { bookingId: b.id, paymentId: p.id, why: lost });
    return { outcome: "refunded" as const, booking: b, refund: true };
  });
  if (result.outcome === "success" && "fresh" in result) {
    // A multi-day event booking gets its entitlements now (a no-op for every other booking). They are
    // also created lazily by readers, so a failure here must not undo a payment that went through.
    await ensureEntitlements(rec.bookingId).catch((e) => console.error("ensureEntitlements failed", rec.bookingId, e));
    queueNotification(rec.bookingId, "confirmed", { actor: "guest" });
  }
  if (result.refund) {
    // Paid after the hold expired (or was cancelled) and the tickets can't be given any more: return the money in full.
    let rf: Awaited<ReturnType<typeof razorpay.refund>>;
    try {
      rf = await razorpay.refund(p.id, p.amount, { bookingId: rec.bookingId, reason: "hold_expired" });
    } catch (e) {
      // The webhook and the browser can get here together; whichever refunded first has recorded it and told the buyer.
      if ((await razorpay.fetchPayment(p.id)).status === "refunded") return { outcome: "refunded", booking: result.booking };
      throw e;
    }
    await repo.payments.insert({ id: newId("pay"), bookingId: rec.bookingId, provider: "razorpay", method: "refund", status: "refund", amount: fromPaise(p.amount), ref: rf.id, gatewayHostId: rec.gatewayHostId ?? null, createdAt: now.toISOString() });
    queueNotification(rec.bookingId, "payment_refunded", { actor: "system", refundAmount: fromPaise(p.amount) });
  }
  return { outcome: result.outcome, booking: result.booking };
}

/**
 * Razorpay webhook: confirms bookings even when the guest closed the tab before returning.
 *
 * `token` is set on a host's own webhook URL; without it this is the platform's webhook. The event
 * must be signed by that account's webhook secret, and is only acted on for a payment that account
 * took. A host's webhook also fires for their sales outside tonite: those orders aren't ours and are ignored.
 */
export async function handleRazorpayWebhook(rawBody: string, signature: string | null, token?: string) {
  if (config.paymentProvider() !== "razorpay") throw new ServiceError(404, "not_found", "Not found");
  const account = token === undefined ? { client: await gatewayForPayment({ gatewayHostId: null }), hostId: null } : await gatewayForWebhookToken(token);
  if (!account) throw new ServiceError(404, "not_found", "Not found");
  if (!signature || !account.client.verifyWebhook(rawBody, signature)) throw new ServiceError(401, "bad_signature", "Invalid signature");
  const evt = JSON.parse(rawBody) as { event: string; payload?: { payment?: { entity?: { id: string; order_id: string | null } } } };
  const payment = evt.payload?.payment?.entity;
  if (!payment?.order_id || !["payment.captured", "payment.authorized", "order.paid", "payment.failed"].includes(evt.event)) return { ignored: true };
  const rec = await repo.payments.byOrderId(payment.order_id);
  if (!rec || (rec.gatewayHostId ?? null) !== account.hostId) return { ignored: true };
  const r = await settle(rec, payment.id);
  return { outcome: r.outcome };
}

/**
 * Return money for a booking. Calls the gateway for Razorpay payments; test-gateway payments just
 * record the refund. Throws (and refunds nothing) if the gateway refuses.
 */
export async function refundBooking(b: Booking, amount: number, reason: string, now = new Date()) {
  if (amount <= 0) return null;
  const paid = (await repo.payments.listByBooking(b.id)).find((p) => p.status === "success" && p.ref === b.paymentRef);
  if (paid?.provider === "razorpay") {
    // Refunds come out of the account that was paid: the host's own balance when they collected it.
    const rf = await (await gatewayForPayment(paid)).refund(paid.ref, toPaise(amount), { bookingId: b.id, reason });
    await repo.payments.insert({ id: newId("pay"), bookingId: b.id, provider: "razorpay", method: "refund", status: "refund", amount, ref: rf.id, gatewayHostId: paid.gatewayHostId ?? null, createdAt: now.toISOString() });
    return rf.id;
  }
  const ref = `rfnd_test_${randomCode(12, "abcdefghijkmnpqrstuvwxyz23456789")}`;
  await repo.payments.insert({ id: ref, bookingId: b.id, provider: paid?.provider ?? "test", method: "refund", status: "refund", amount, ref, createdAt: now.toISOString() });
  return ref;
}

/**
 * Cancel a settled booking and refund `amount`. The booking is claimed first (so two cancels can't
 * both refund), the gateway is called outside any transaction, and a failed refund restores it.
 *
 * `refuse` is asked once more inside the claim (same transaction as the status change) and stops the
 * cancel with its message: multi-day events use it so a booking admitted a moment ago isn't refunded.
 */
export async function cancelWithRefund(id: string, expect: Booking["status"][], amount: number, reason: string, now = new Date(), refuse?: (b: Booking) => Promise<string | null>) {
  const claimed = await repo.transaction(async () => {
    const b = await repo.bookings.byId(id);
    if (!b || !expect.includes(b.status)) return null;
    const why = refuse ? await refuse(b) : null;
    if (why) throw conflict(why, "cancel_not_allowed");
    await repo.bookings.update(id, { status: "cancelled" });
    return b;
  });
  if (!claimed) throw conflict("This booking has already changed. Refresh and try again.");
  try {
    await refundBooking(claimed, amount, reason, now);
  } catch (e) {
    await repo.bookings.update(id, { status: claimed.status });
    throw e;
  }
  return (await repo.bookings.update(id, { status: amount > 0 ? "refunded" : "cancelled" }))!;
}
