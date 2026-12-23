import "server-only";
import { isPayAtVenue, type Booking } from "@/contracts";
import { repo } from "@/repositories";
import { moneyParts, splitWords } from "@/lib/split-payment";
import { addDays, daysBetween, fromISO, istParts, weekdayOf } from "@/lib/time";
import { assertOperate, hostTargets, type HostContext } from "./host";
import { assertCan, can } from "./host-permissions";
import { accountPhones, accountsToLook, bookingPhone, tagsByPhone, tagsText } from "./member-tags";

/**
 * Host reports: income, occupancy and timing patterns over a date range (by booking start date,
 * IST). Money fields are null for managers, as everywhere else in the console. Online and
 * host-recorded bookings are shown side by side so a venue sees its whole day, not just the app's.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;
const COUNTED: Booking["status"][] = ["confirmed", "checked_in", "requested"];
const SETTLED: Booking["status"][] = ["confirmed", "checked_in", "requested", "cancelled", "refunded", "no_show"];

export type ReportRange = "7d" | "30d" | "90d" | "custom";

export interface HostReport {
  from: string;
  to: string;
  days: number;
  owner: boolean;
  summary: {
    bookings: number;
    cancelled: number;
    cancelRate: number;
    checkedIn: number;
    checkInRate: number;
    /** Guests marked as never having turned up. */
    noShows: number;
    /** Pay-at-venue bookings in the period and how much of that is still uncollected (owner only). */
    payAtVenue: number;
    payAtVenueDue: number | null;
    courtHours: number;
    tickets: number;
    uniqueGuests: number;
    repeatGuests: number;
    repeatRate: number;
    gross: number | null;
    onlineGross: number | null;
    /** Recorded by the team (at the venue, the box office). Imports are not in here. */
    offlineGross: number | null;
    /** Sold elsewhere and imported from a sheet (another ticketing site, a guest list). */
    importedGross: number | null;
    refunds: number | null;
    due: number | null;
    extras: number | null;
    avgTicket: number | null;
    /** Change vs the previous period of the same length (null when nothing to compare). */
    trend: { bookings: number | null; gross: number | null };
  };
  byDay: { date: string; bookings: number; gross: number | null; online: number; host: number; imported: number }[];
  byHour: { hour: number; bookings: number; share: number }[];
  byWeekday: { weekday: number; bookings: number }[];
  occupancy: { resourceId: string; name: string; sport: string; venue: string; bookedHours: number; openHours: number; pct: number; gross: number | null }[];
  byTarget: { id: string; title: string; kind: "event" | "venue"; bookings: number; gross: number | null }[];
  /** "import" only when the period has imported bookings. */
  sources: { source: "online" | "host" | "import"; bookings: number; gross: number | null }[];
  /** Imported bookings by where they were sold ("Not given" when the sheet didn't say). */
  soldVia: { via: string; bookings: number; gross: number | null }[];
  methods: { method: string; bookings: number; gross: number | null }[];
  topGuests: { name: string; phone: string; bookings: number; lastAt: string; spend: number | null }[];
}

export function reportWindow(range: ReportRange, from: string | undefined, to: string | undefined, now = new Date()) {
  const today = istParts(now).ymd;
  if (range === "custom" && from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && to >= from && daysBetween(from, to) <= 366) return { from, to };
  const n = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  return { from: addDays(today, -(n - 1)), to: today };
}

export async function hostReport(ctx: HostContext, range: ReportRange, custom: { from?: string; to?: string; target?: string } = {}, now = new Date()): Promise<HostReport> {
  assertOperate(ctx);
  assertCan(ctx, "reports");
  const { from, to } = reportWindow(range, custom.from, custom.to, now);
  const days = daysBetween(from, to) + 1;
  const prevFrom = addDays(from, -days);
  const prevTo = addDays(from, -1);
  const { listings, venues } = await hostTargets(ctx);
  const tl = custom.target ? listings.filter((l) => l.id === custom.target) : listings;
  const tv = custom.target ? venues.filter((v) => v.id === custom.target) : venues;
  const [all, resources, users] = await Promise.all([
    repo.bookings.listForTargets(tl.map((l) => l.id), tv.map((v) => v.id)),
    repo.venues.resources(tv.map((v) => v.id)),
    Promise.resolve(null),
  ]);
  void users;
  const rules = await repo.venues.slotRules(resources.map((r) => r.id));
  const money = (v: number) => (can(ctx, "money") ? r2(v) : null);
  const inRange = (b: Booking, a: string, z: string) => {
    const d = fromISO(b.startsAt).ymd;
    return d >= a && d <= z;
  };
  const settled = all.filter((b) => SETTLED.includes(b.status) && inRange(b, from, to));
  const counted = settled.filter((b) => COUNTED.includes(b.status));
  const prev = all.filter((b) => COUNTED.includes(b.status) && inRange(b, prevFrom, prevTo));
  const refunded = await repo.payments.refundTotals(settled.filter((b) => b.status === "refunded" || b.status === "cancelled").map((b) => b.id));
  const value = (b: Booking) => b.price.subtotal - b.price.discount;
  const gross = (list: Booking[]) => list.reduce((s, b) => s + value(b), 0);
  const hours = (b: Booking) => b.items.filter((i) => i.resourceId && i.startsAt && i.endsAt).reduce((s, i) => s + (new Date(i.endsAt!).getTime() - new Date(i.startsAt!).getTime()) / 3_600_000, 0);
  const pct = (cur: number, before: number) => (before > 0 ? Math.round(((cur - before) / before) * 100) : null);

  // Guests: by phone when there is one, else by account.
  const guestKey = (b: Booking) => (b.attendee?.phone && /^[6-9]\d{9}$/.test(b.attendee.phone) ? b.attendee.phone : b.userId);
  const guests = new Map<string, { name: string; phone: string; bookings: number; lastAt: string; spend: number }>();
  for (const b of counted) {
    const k = guestKey(b);
    const g = guests.get(k) ?? { name: b.attendee?.name ?? "Guest", phone: /^[6-9]\d{9}$/.test(k) ? k : "", bookings: 0, lastAt: b.startsAt, spend: 0 };
    g.bookings++;
    g.spend = r2(g.spend + value(b));
    if (b.startsAt > g.lastAt) g.lastAt = b.startsAt;
    if (b.attendee?.name) g.name = b.attendee.name;
    guests.set(k, g);
  }
  const repeat = [...guests.values()].filter((g) => g.bookings > 1).length;

  const byDay = Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    const list = counted.filter((b) => fromISO(b.startsAt).ymd === date);
    return { date, bookings: list.length, gross: money(gross(list)), online: list.filter((b) => !b.importId && (b.source ?? "online") === "online").length, host: list.filter((b) => !b.importId && b.source === "host").length, imported: list.filter((b) => !!b.importId).length };
  });
  const hourCounts = new Map<number, number>();
  for (const b of counted) hourCounts.set(Math.floor(fromISO(b.startsAt).mins / 60), (hourCounts.get(Math.floor(fromISO(b.startsAt).mins / 60)) ?? 0) + 1);
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, bookings: hourCounts.get(hour) ?? 0, share: counted.length ? Math.round(((hourCounts.get(hour) ?? 0) / counted.length) * 100) : 0 })).filter((h) => h.hour >= 5);
  const byWeekday = Array.from({ length: 7 }, (_, weekday) => ({ weekday, bookings: counted.filter((b) => weekdayOf(fromISO(b.startsAt).ymd) === weekday).length }));

  // Court occupancy: booked hours over the hours the court was open in the period (today counts as a full day).
  const occupancy = resources
    .map((r) => {
      const rule = rules.find((x) => x.resourceId === r.id);
      const openPerDay = rule ? Math.max(0, rule.closeMins - rule.openMins) / 60 : 0;
      const list = counted.filter((b) => b.items.some((i) => i.resourceId === r.id));
      const bookedHours = list.reduce((s, b) => s + b.items.filter((i) => i.resourceId === r.id && i.startsAt && i.endsAt).reduce((a, i) => a + (new Date(i.endsAt!).getTime() - new Date(i.startsAt!).getTime()) / 3_600_000, 0), 0);
      const openHours = openPerDay * days;
      return { resourceId: r.id, name: r.name, sport: r.sport, venue: tv.find((v) => v.id === r.venueId)?.name ?? "", bookedHours: r2(bookedHours), openHours: r2(openHours), pct: openHours > 0 ? Math.min(100, Math.round((bookedHours / openHours) * 100)) : 0, gross: money(gross(list)) };
    })
    .sort((a, b) => b.pct - a.pct);

  const byTarget = [
    ...tv.map((v) => ({ id: v.id, title: v.name, kind: "venue" as const, list: counted.filter((b) => b.venueId === v.id) })),
    ...tl.map((l) => ({ id: l.id, title: l.title, kind: "event" as const, list: counted.filter((b) => b.listingId === l.id) })),
  ]
    .filter((t) => t.list.length)
    .map(({ list, ...t }) => ({ ...t, bookings: list.length, gross: money(gross(list)) }))
    .sort((a, b) => b.bookings - a.bookings);

  // Imported bookings were sold somewhere else (another ticketing site, a guest list): a line of their own, not "at the venue".
  const imported = counted.filter((b) => !!b.importId);
  const bySource = (source: "online" | "host" | "import") => (source === "import" ? imported : counted.filter((b) => !b.importId && (b.source ?? "online") === source));
  const methodOf = (b: Booking) => (b.importId && b.paymentMethod === "online" ? "elsewhere" : b.paymentMethod ?? (b.paymentRef ? "online" : b.price.total === 0 ? "free" : "online"));
  const vias = new Map<string, Booking[]>();
  for (const b of imported) {
    const via = b.soldVia?.trim() || "Not given";
    vias.set(via, [...(vias.get(via) ?? []), b]);
  }
  // Paid part cash, part UPI: each part counts under its own method.
  const partsOf = (b: Booking) => moneyParts(methodOf(b), b.cashPart, gross([b]));
  const methodSet = [...new Set(counted.flatMap((b) => partsOf(b).map((p) => p.method)))];
  const extrasTotal = counted.reduce((s, b) => s + b.items.filter((i) => !i.resourceId && !i.ticketTypeId).reduce((a, i) => a + i.unitPrice * i.qty, 0), 0);
  const online = bySource("online");
  const host = bySource("host");

  return {
    from,
    to,
    days,
    owner: can(ctx, "money"),
    summary: {
      bookings: counted.length,
      cancelled: settled.filter((b) => b.status === "cancelled" || b.status === "refunded").length,
      cancelRate: settled.length ? Math.round((settled.filter((b) => b.status === "cancelled" || b.status === "refunded").length / settled.length) * 100) : 0,
      noShows: settled.filter((b) => b.status === "no_show").length,
      payAtVenue: counted.filter(isPayAtVenue).length,
      payAtVenueDue: money(counted.filter(isPayAtVenue).reduce((s, b) => s + (b.amountDue ?? 0), 0)),
      checkedIn: counted.filter((b) => b.status === "checked_in").length,
      checkInRate: counted.length ? Math.round((counted.filter((b) => b.status === "checked_in").length / counted.filter((b) => new Date(b.endsAt).getTime() < now.getTime()).length || 0) * 100) : 0,
      courtHours: r2(counted.reduce((s, b) => s + hours(b), 0)),
      tickets: counted.filter((b) => b.kind === "listing").reduce((s, b) => s + b.items.filter((i) => i.ticketTypeId).reduce((a, i) => a + i.qty, 0), 0),
      uniqueGuests: guests.size,
      repeatGuests: repeat,
      repeatRate: guests.size ? Math.round((repeat / guests.size) * 100) : 0,
      gross: money(gross(counted)),
      onlineGross: money(gross(online)),
      offlineGross: money(gross(host)),
      importedGross: money(gross(imported)),
      refunds: money([...refunded.values()].reduce((s, v) => s + v, 0)),
      due: money(counted.reduce((s, b) => s + (b.amountDue ?? 0), 0)),
      extras: money(extrasTotal),
      avgTicket: counted.length ? money(gross(counted) / counted.length) : money(0),
      trend: { bookings: pct(counted.length, prev.length), gross: can(ctx, "money") ? pct(gross(counted), gross(prev)) : null },
    },
    byDay,
    byHour,
    byWeekday,
    occupancy,
    byTarget,
    sources: (imported.length ? (["online", "host", "import"] as const) : (["online", "host"] as const)).map((source) => ({ source, bookings: bySource(source).length, gross: money(gross(bySource(source))) })),
    soldVia: [...vias].map(([via, list]) => ({ via, bookings: list.length, gross: money(gross(list)) })).sort((a, b) => b.bookings - a.bookings),
    methods: methodSet.map((method) => {
      const parts = counted.flatMap((b) => partsOf(b).filter((p) => p.method === method));
      return { method, bookings: parts.length, gross: money(r2(parts.reduce((s, p) => s + p.amount, 0))) };
    }).sort((a, b) => b.bookings - a.bookings),
    topGuests: [...guests.values()]
      .sort((a, b) => b.bookings - a.bookings || b.spend - a.spend)
      .slice(0, 10)
      .map((g) => ({ ...g, phone: g.phone ? `${g.phone.slice(0, 2)}XXXXX${g.phone.slice(-3)}` : "", spend: money(g.spend) })),
  };
}

/** CSV of the report's bookings, one row per booking. */
export async function hostReportCsv(ctx: HostContext, range: ReportRange, custom: { from?: string; to?: string; target?: string } = {}, now = new Date()) {
  assertOperate(ctx);
  assertCan(ctx, "reports");
  // Guest names and numbers are "See bookings".
  const guests = can(ctx, "bookings");
  const { from, to } = reportWindow(range, custom.from, custom.to, now);
  const { listings, venues } = await hostTargets(ctx);
  const all = (await repo.bookings.listForTargets(listings.map((l) => l.id), venues.map((v) => v.id))).filter((b) => {
    const d = fromISO(b.startsAt).ymd;
    return SETTLED.includes(b.status) && d >= from && d <= to && (!custom.target || b.listingId === custom.target || b.venueId === custom.target);
  });
  // The guest's member tags with this organiser (read once, matched by phone). Like name and number, "See bookings" only.
  const [tags, accounts] = guests ? await Promise.all([tagsByPhone(ctx.host.id), accountPhones(accountsToLook(all))]) : [new Map<string, string[]>(), new Map<string, string>()];
  const head = ["Code", "Starts", "Ends", "Listing", "Items", "Guest", "Phone", "Status", "Source", "Sold via", "Reference", "Payment", ...(can(ctx, "money") ? ["Ticket value", "Amount due"] : []), "Tags"];
  const rows = all
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((b) => [
      b.code,
      b.startsAt,
      b.endsAt,
      b.title,
      b.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.label}`).join("; "),
      guests ? (b.attendee?.name ?? "") : "",
      guests ? (b.attendee?.phone ?? "") : "",
      b.status,
      b.importId ? "import" : (b.source ?? "online"),
      b.soldVia ?? "",
      b.externalRef ?? "",
      b.importId && b.paymentMethod === "online" ? "elsewhere" : b.paymentMethod === "split" ? splitWords(can(ctx, "money") ? b.cashPart : null, r2(b.price.subtotal - b.price.discount)) : (b.paymentMethod ?? (b.paymentRef ? "online" : "")),
      ...(can(ctx, "money") ? [String(r2(b.price.subtotal - b.price.discount)), String(b.amountDue ?? 0)] : []),
      guests ? tagsText(tags, bookingPhone(b, accounts)) : "",
    ]);
  return [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}
