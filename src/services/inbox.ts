import "server-only";
import type { Booking, HostMember } from "@/contracts";
import { repo } from "@/repositories";
import type { InboxItem } from "@/repositories/types";
import { newId } from "@/lib/crypto";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, fromISO } from "@/lib/time";
import { urlId } from "@/lib/url-id";

/**
 * The in-app inbox: what a signed-in user sees under the bell. Written alongside the SMS / WhatsApp /
 * email messages in `notifications.ts`, but it is silent, so it ignores channel preferences and the
 * host's quiet hours. Rows are keyed per (user, dedupe key): a repeated booking event writes nothing.
 */

export type InboxKind =
  | "guest_confirmed"
  | "guest_cancelled"
  | "guest_rescheduled"
  | "guest_updated"
  | "guest_no_show"
  | "guest_payment_refunded"
  | "host_new_booking"
  | "host_cancelled"
  | "host_rescheduled";

export interface InboxVars {
  title: string;
  startsAt: string;
  code: string;
  customer: string;
  oldStartsAt?: string;
  change?: string;
  refundAmount?: number;
  due?: number;
  count?: number;
}

/** Absolute date (stored text must not say "Tomorrow" once tomorrow has passed). */
const when = (iso: string) => {
  const { ymd, mins } = fromISO(iso);
  return `${formatDate(ymd)} · ${formatMins(mins, { compact: true })}`;
};

export function inboxCopy(kind: InboxKind, v: InboxVars): { title: string; body: string } {
  const at = when(v.startsAt);
  const due = v.due && v.due > 0 ? ` ${formatINR(v.due)} due at the venue.` : "";
  switch (kind) {
    case "guest_confirmed":
      return { title: "Booking confirmed", body: `${v.title} · ${at}. Booking code ${v.code}.${due}` };
    case "guest_cancelled":
      return {
        title: "Booking cancelled",
        body: `${v.title} · ${at}.${v.refundAmount && v.refundAmount > 0 ? ` ${formatINR(v.refundAmount)} will be refunded to your original payment method in 5-7 days.` : ""}`,
      };
    case "guest_rescheduled":
      return { title: "Booking moved", body: `${v.title} is now on ${at}.` };
    case "guest_updated":
      return { title: "Booking updated", body: `${v.title}: ${v.change ?? "details changed"}.${due}` };
    case "guest_no_show":
      return { title: "Marked as a no-show", body: `${v.title} · ${at}. Contact the host if this is a mistake.` };
    case "guest_payment_refunded":
      return {
        title: "Payment refunded, no ticket booked",
        body: `Your payment for ${v.title} arrived after your hold ran out.${v.refundAmount ? ` ${formatINR(v.refundAmount)} will be refunded to your original payment method in 5-7 days.` : ""} Please book again if you'd still like to come.`,
      };
    case "host_new_booking":
      return { title: v.count && v.count > 1 ? `${v.count} new bookings` : "New booking", body: `${v.customer} · ${v.title} · ${at}` };
    case "host_cancelled":
      return { title: "Booking cancelled", body: `${v.customer} · ${v.title} · ${at}` };
    case "host_rescheduled":
      return { title: "Booking moved", body: `${v.customer} · ${v.title}${v.oldStartsAt ? ` · ${when(v.oldStartsAt)} → ${at}` : ` · now ${at}`}` };
  }
}

/** Write one inbox row; false when this user already has one for the key. Never throws. */
export async function addToInbox(input: { userId: string; kind: InboxKind; dedupeKey: string; vars: InboxVars; href: string | null; bookingId: string | null }, now = new Date()): Promise<boolean> {
  const { title, body } = inboxCopy(input.kind, input.vars);
  const row: InboxItem = {
    id: newId("inb"),
    userId: input.userId,
    kind: input.kind,
    dedupeKey: input.dedupeKey.slice(0, 255),
    title,
    body,
    href: input.href,
    bookingId: input.bookingId,
    readAt: null,
    createdAt: now.toISOString(),
  };
  try {
    return await repo.inbox.tryInsert(row);
  } catch (e) {
    console.error("[inbox] insert failed", input.kind, (e as Error).message);
    return false;
  }
}

/** Team members with an account who should see this booking: owners always, others when it is in their scope. */
export function teamInboxUsers(members: HostMember[], targetId: string, toManagers: boolean): string[] {
  const ids = new Set<string>();
  for (const m of members) {
    if (m.status !== "active" || !m.userId) continue;
    if (m.role === "owner" || (toManagers && (m.scope === null || m.scope.includes(targetId)))) ids.add(m.userId);
  }
  return [...ids];
}

export const guestBookingHref = (b: Booking) => `/me/bookings/${urlId(b.id)}`;
export const HOST_BOOKINGS_HREF = "/host/bookings";

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface InboxEntry {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  createdAt: string;
}

export interface InboxPage {
  items: InboxEntry[];
  unread: number;
  /** Pass as `before` for the next page; null at the end. */
  next: string | null;
}

const PAGE = 30;

export async function listInbox(userId: string, before?: string): Promise<InboxPage> {
  const [rows, unread] = await Promise.all([repo.inbox.listByUser(userId, { before, limit: PAGE + 1 }), repo.inbox.countUnread(userId)]);
  const page = rows.slice(0, PAGE);
  return {
    items: page.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: r.href, read: r.readAt !== null, createdAt: r.createdAt })),
    unread,
    next: rows.length > PAGE ? page[page.length - 1].createdAt : null,
  };
}

export const unreadCount = (userId: string) => repo.inbox.countUnread(userId);

export async function markInboxRead(userId: string, ids: string[] | null, now = new Date()): Promise<{ unread: number }> {
  await repo.inbox.markRead(userId, ids, now.toISOString());
  return { unread: await repo.inbox.countUnread(userId) };
}
