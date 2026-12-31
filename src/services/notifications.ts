import "server-only";
import { bookingSeller } from "./seller";
import type { Booking, Host, HostMember } from "@/contracts";
import { repo } from "@/repositories";
import type { NotificationRecord } from "@/repositories/types";
import { newId } from "@/lib/crypto";
import { deliverMessage, type MessageKind, type MessageVars } from "@/lib/providers/messaging";
import { smsProvider, whatsappProvider } from "@/lib/providers/sms";
import { sendBookingOnWhatsApp } from "@/lib/providers/whatsapp-booking";
import { bookingLink, deliverEmail, emailProvider, renderBookingEmail } from "@/lib/providers/email";
import { formatINR } from "@/lib/pricing";
import { formatWhen, istParts } from "@/lib/time";
import { hostSettings } from "./host-settings";
import { whatsappConfirmationsOn } from "./listing-whatsapp";
import { DEFAULT_NOTIFICATIONS } from "./users";
import { addToInbox, guestBookingHref, HOST_BOOKINGS_HREF, teamInboxUsers, type InboxKind, type InboxVars } from "./inbox";

/**
 * Booking messages to guests (SMS or WhatsApp, plus an email when they gave an address) and host teams. Called after the booking write has committed and never
 * awaited by the request that triggered it: a provider outage can't break a booking. Every attempt
 * is logged in `notifications`, and the (booking, event, recipient) key makes a repeat call a no-op.
 *
 * Who hears what is configurable at three levels: the guest's notification preferences (WhatsApp or
 * SMS), the host's settings (which events, who on the team, quiet hours) and the platform's provider
 * configuration (templates per kind).
 *
 * Each event also lands in the in-app inbox (see inbox.ts) of the guest's account and of team members
 * with an account. The inbox is silent, so it skips channel preferences and quiet hours.
 */

export type BookingEventName = "confirmed" | "cancelled" | "rescheduled" | "updated" | "no_show" | "payment_refunded";

export interface NotifyOptions {
  /** Who caused it; the team isn't alerted about its own actions unless its settings say so. */
  actor: "guest" | "host" | "admin" | "system";
  /** Distinguishes repeatable events (a second move, a second charge). Defaults to the event name. */
  dedupe?: string;
  /** For `updated`: one line saying what changed. */
  change?: string;
  refundAmount?: number;
  oldStartsAt?: string;
  /** Bookings created together (bulk): one message for the batch. */
  count?: number;
  guest?: boolean;
  host?: boolean;
}

const GUEST_KIND: Record<BookingEventName, MessageKind> = { confirmed: "guest_confirmed", cancelled: "guest_cancelled", rescheduled: "guest_rescheduled", updated: "guest_updated", no_show: "guest_no_show", payment_refunded: "guest_payment_refunded" };
const HOST_KIND: Partial<Record<BookingEventName, MessageKind>> = { confirmed: "host_new_booking", cancelled: "host_cancelled", rescheduled: "host_rescheduled" };

const isMobile = (p: string | null | undefined): p is string => !!p && /^[6-9]\d{9}$/.test(p);
const isEmail = (e: string | null | undefined): e is string => !!e && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/** Pending sends, so tests (and graceful shutdown) can wait for them. */
const pending = new Set<Promise<unknown>>();
export function flushNotifications() {
  return Promise.allSettled([...pending]);
}

/** Fire and forget: errors are logged, never thrown into the request. */
export function queueNotification(bookingId: string, event: BookingEventName, opts: NotifyOptions) {
  const p = notifyBooking(bookingId, event, opts).catch((e) => console.error("[notify]", bookingId, event, e));
  pending.add(p);
  void p.finally(() => pending.delete(p));
  return p;
}

async function hostFor(b: Booking): Promise<{ host: Host; targetId: string } | null> {
  const targetId = b.listingId ?? b.venueId;
  if (!targetId) return null;
  const hostId = b.listingId ? (await repo.listings.byId(b.listingId))?.hostId : (await repo.venues.byId(b.venueId!))?.hostId;
  const host = hostId ? await repo.hosts.byId(hostId) : null;
  return host ? { host, targetId } : null;
}

function inQuietHours(from: number | null, to: number | null, now: Date) {
  if (from === null || to === null || from === to) return false;
  const m = istParts(now).mins;
  return from < to ? m >= from && m < to : m >= from || m < to;
}

function teamRecipients(host: Host, members: HostMember[], targetId: string, now: Date) {
  const s = hostSettings(host).alerts;
  if (!s.enabled || inQuietHours(s.quietFromMins, s.quietToMins, now)) return [];
  const phones = new Set<string>();
  if (isMobile(host.contactPhone)) phones.add(host.contactPhone);
  if (s.toManagers)
    for (const m of members) if (m.status === "active" && (m.scope === null || m.scope.includes(targetId)) && isMobile(m.phone)) phones.add(m.phone);
  for (const p of s.extraPhones) if (isMobile(p)) phones.add(p);
  return [...phones];
}

function messageVars(b: Booking, userName: string | undefined, opts: Pick<NotifyOptions, "refundAmount" | "change" | "oldStartsAt">, count: number, now: Date): MessageVars {
  return {
    title: b.title,
    venue: b.venueName || "Venue to be shared",
    when: formatWhen(b.startsAt, now),
    code: b.code,
    customer: b.attendee?.name ?? userName ?? "Guest",
    amount: b.price.total > 0 ? formatINR(b.price.subtotal - b.price.discount) : "free",
    due: (b.amountDue ?? 0) > 0 ? formatINR(b.amountDue!) : undefined,
    refund: opts.refundAmount && opts.refundAmount > 0 ? `${formatINR(opts.refundAmount)} will be refunded to your original payment method in 5-7 days.` : undefined,
    change: opts.change,
    oldWhen: opts.oldStartsAt ? formatWhen(opts.oldStartsAt, now) : undefined,
    count: String(count),
  };
}

/**
 * The team re-sends a confirmed booking's ticket email, to the address on the booking or one they type in.
 * Sent straight away (not queued) so the team sees whether it went, and logged like every other message.
 */
export async function resendTicketEmail(b: Booking, to: string, now = new Date()): Promise<NotificationRecord> {
  if (!isEmail(to)) throw new Error("Invalid email");
  const user = await repo.users.byId(b.userId);
  const vars = { ...messageVars(b, user?.name ?? undefined, {}, 1, now), seller: (await bookingSeller(b)) ?? undefined };
  const rec: NotificationRecord = {
    id: newId("ntf"), bookingId: b.id, kind: "guest_confirmed", dedupeKey: `resend:${now.getTime()}:guest`, recipient: to.toLowerCase(), audience: "guest",
    channel: "email", status: "skipped", provider: emailProvider(), providerRef: null, error: "pending", body: null, createdAt: now.toISOString(),
  };
  await repo.notifications.tryInsert(rec);
  try {
    const d = await deliverEmail(rec.recipient, await renderBookingEmail("guest_confirmed", vars, bookingLink(b.id)), `${b.id}:${rec.dedupeKey}:email`);
    Object.assign(rec, { status: d.status, provider: d.provider, providerRef: d.ref, body: d.body, error: d.reason ?? null });
  } catch (e) {
    Object.assign(rec, { status: "failed", error: String((e as Error).message).slice(0, 300) });
  }
  await repo.notifications.update(rec.id, { status: rec.status, provider: rec.provider, providerRef: rec.providerRef, body: rec.body, error: rec.error });
  return rec;
}

export async function notifyBooking(bookingId: string, event: BookingEventName, opts: NotifyOptions, now = new Date()): Promise<NotificationRecord[]> {
  const b = await repo.bookings.byId(bookingId);
  if (!b) return [];
  const ctx = await hostFor(b);
  if (!ctx) return [];
  const { host, targetId } = ctx;
  const settings = hostSettings(host);
  const user = await repo.users.byId(b.userId);
  const dedupe = opts.dedupe ?? event;
  const count = opts.count ?? 1;
  const vars = { ...messageVars(b, user?.name ?? undefined, opts, count, now), seller: (await bookingSeller(b)) ?? undefined };

  // In-app inbox. Walk-in placeholder accounts (no real mobile) get nothing.
  const hostKind = HOST_KIND[event];
  const flag = event === "confirmed" ? settings.alerts.newBooking : event === "cancelled" ? settings.alerts.cancellation : event === "rescheduled" ? settings.alerts.reschedule : false;
  const ownAction = opts.actor === "host" && !settings.alerts.hostBookings;
  const teamWanted = (opts.host ?? true) && !!hostKind && flag && !ownAction;
  const members = teamWanted ? await repo.members.listByHost(host.id) : [];
  const inboxVars: InboxVars = {
    title: b.title,
    startsAt: b.startsAt,
    code: b.code,
    customer: vars.customer ?? "Guest",
    oldStartsAt: opts.oldStartsAt,
    change: opts.change,
    refundAmount: opts.refundAmount,
    due: b.amountDue ?? 0,
    count,
  };
  if ((opts.guest ?? true) && user && isMobile(user.phone)) {
    await addToInbox({ userId: user.id, kind: GUEST_KIND[event] as InboxKind, dedupeKey: `${b.id}:${dedupe}:guest`, vars: inboxVars, href: guestBookingHref(b), bookingId: b.id }, now);
  }
  if (teamWanted) {
    for (const userId of teamInboxUsers(members, targetId, settings.alerts.toManagers)) {
      if (userId === b.userId) continue;
      await addToInbox({ userId, kind: hostKind as InboxKind, dedupeKey: `${b.id}:${dedupe}:host`, vars: inboxVars, href: HOST_BOOKINGS_HREF, bookingId: b.id }, now);
    }
  }

  const jobs: { kind: MessageKind; recipient: string; audience: "guest" | "host"; channel: "sms" | "whatsapp" | "email" }[] = [];

  // Guest: the number on the booking, else the account's. Walk-ins without a number get nothing.
  const guestWanted = (opts.guest ?? true) && settings.guestMessages.enabled && (b.source !== "host" || settings.guestMessages.forHostBookings);
  const guestPhone = isMobile(b.attendee?.phone) ? b.attendee!.phone : isMobile(user?.phone) ? user!.phone : null;
  if (guestWanted && guestPhone) {
    const prefs = user?.notifications ?? DEFAULT_NOTIFICATIONS;
    jobs.push({ kind: GUEST_KIND[event], recipient: guestPhone, audience: "guest", channel: prefs.whatsapp ? "whatsapp" : "sms" });
  }
  // Guest email: to the address given on the booking ("Email for tickets"), unless they switched email off.
  const guestEmail = isEmail(b.attendee?.email) ? b.attendee!.email!.toLowerCase() : null;
  if (guestWanted && guestEmail && (user?.notifications ?? DEFAULT_NOTIFICATIONS).email) {
    jobs.push({ kind: GUEST_KIND[event], recipient: guestEmail, audience: "guest", channel: "email" });
  }

  // Team: per the host's alert settings.
  if (teamWanted) {
    for (const phone of teamRecipients(host, members, targetId, now)) {
      if (phone === guestPhone) continue;
      jobs.push({ kind: hostKind, recipient: phone, audience: "host", channel: settings.alerts.channel });
    }
  }

  const provider = smsProvider();
  // Confirmation with the ticket QR through Meta, for events that have it switched on. Not for requests still waiting on
  // the host, nor one message standing for several bookings: the template says "confirmed" and carries one ticket.
  const onWhatsApp = event === "confirmed" && b.status === "confirmed" && count === 1 && !!b.listingId && whatsappProvider() === "meta" && (await whatsappConfirmationsOn(b.listingId));
  const out: NotificationRecord[] = [];
  for (const job of jobs) {
    const rec: NotificationRecord = {
      id: newId("ntf"),
      bookingId: b.id,
      kind: job.kind,
      dedupeKey: `${dedupe}:${job.audience}`,
      recipient: job.recipient,
      audience: job.audience,
      channel: job.channel,
      status: "skipped",
      provider: job.channel === "email" ? emailProvider() : provider,
      providerRef: null,
      error: "pending",
      body: null,
      createdAt: now.toISOString(),
    };
    // Claim the (booking, event, number) slot first so a concurrent or repeated call sends nothing twice.
    if (!(await repo.notifications.tryInsert(rec))) continue;
    try {
      if (job.channel === "email") {
        const d = await deliverEmail(job.recipient, await renderBookingEmail(job.kind, vars, bookingLink(b.id)), `${b.id}:${rec.dedupeKey}:email`);
        Object.assign(rec, { status: d.status, provider: d.provider, providerRef: d.ref, body: d.body, error: d.reason ?? null });
      } else if (onWhatsApp && job.kind === "guest_confirmed" && job.channel === "whatsapp") {
        rec.provider = "meta";
        const d = await sendBookingOnWhatsApp(job.recipient, b, user?.name);
        Object.assign(rec, { status: "sent", providerRef: d.ref, body: d.body, error: null });
      } else {
        const d = await deliverMessage(job.recipient, job.kind, vars, job.channel, provider);
        Object.assign(rec, { status: d.status, channel: d.channel, provider: d.provider, providerRef: d.ref, body: d.body, error: d.reason ?? null });
      }
    } catch (e) {
      Object.assign(rec, { status: "failed", error: String((e as Error).message).slice(0, 300) });
      console.error("[notify] send failed", b.code, job.kind, job.channel === "email" ? "email" : job.recipient.slice(-4), (e as Error).message);
    }
    await repo.notifications.update(rec.id, { status: rec.status, channel: rec.channel, provider: rec.provider, providerRef: rec.providerRef, body: rec.body, error: rec.error });
    out.push(rec);
  }
  return out;
}
