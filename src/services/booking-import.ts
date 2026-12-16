import "server-only";
import { createHash } from "node:crypto";
import type { Booking, BookingItem, JourneyTemplate, Listing, PriceBreakdown } from "@/contracts";
import { repo } from "@/repositories";
import { newId, randomCode } from "@/lib/crypto";
import { festivalUnitPrice, passAdmits } from "@/lib/festival/cart";
import { formatDate, istParts } from "@/lib/time";
import {
  norm,
  readBookingSheet,
  templateCsv,
  ticketColumns,
  type ImportPayment,
  type SheetCatalog,
  type SheetRow,
} from "@/lib/imports/booking-sheet";
import { grantEntitlements } from "./bookings";
import { ENTITLED, heldEntry, isFestival } from "./festival";
import { badRequest, conflict, forbidden, notFound, ServiceError } from "./errors";
import { assertOperate, hostTargets, type HostContext } from "./host";
import { guestAccount } from "./host-ops";
import { canEditBookings, hostSettings } from "./host-settings";
import { loadInventory, UNLIMITED, type ListingInventory } from "./inventory";
import { queueNotification } from "./notifications";
import { rateLimit } from "./rate-limit";

/**
 * Bring bookings made elsewhere (another ticketing site, the box office, a sponsor's guest list) into an
 * event from a filled-in sheet. Each row becomes a confirmed booking under the guest's mobile number,
 * exactly like a booking the team records at the venue (`source: "host"`): the guest finds it in their
 * account, the gate scans its QR or finds it by number, and a pass's credits work at the stalls.
 *
 * The same function checks the file and imports it (`planImport`), so the preview the organiser approves
 * is what gets imported. Importing re-reads the file on the server, inside one transaction, and imports
 * every row or none.
 *
 * Rules, compared with a booking on the site:
 * - Stock applies (counting the rows above in the same file), and so does "an add-on needs entry for that day".
 * - Where an item is sold, the per-order limit and which pass tier is on sale don't: the sale already
 *   happened elsewhere.
 * - The amount is what the sheet says was paid; without one, the ticket prices. No platform fee, and the
 *   money never enters the payout statement (`paymentRef` stays null): the organiser already has it.
 * - A row already imported (same source and reference, or the very same row) is skipped, so a sheet that
 *   grows can be uploaded again.
 * - Messages to guests go out only when the organiser ticks the box, and only as the event's guest message
 *   settings allow. The team gets no alert per imported booking.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;
const hostPrice = (total: number): PriceBreakdown => ({ subtotal: r2(total), discount: 0, convenienceFee: 0, gstOnFee: 0, total: r2(total) });

export interface ImportDefaults {
  /** Where these were sold, for rows without a Source ("BookMyShow"). */
  source: string | null;
  /** How they were paid, for rows without a Payment. Null: paid on the source site, or free when the amount is 0. */
  payment: ImportPayment | null;
}

export type RowStatus = "ready" | "error" | "skip";

export interface PlannedRow {
  line: number;
  status: RowStatus;
  name: string;
  phone: string | null;
  email: string | null;
  /** What it books, as the booking will show it ("Entry · Day 1", "Season Pass"). */
  lines: { ticketTypeId: string; label: string; qty: number }[];
  /** The date, for an event with several dates. */
  date: string | null;
  amount: number;
  payment: ImportPayment;
  source: string | null;
  reference: string | null;
  notes: string | null;
  errors: string[];
  warnings: string[];
  /** Why it is skipped (already imported as this booking). */
  skipped: { code: string; why: string } | null;
}

export interface ImportPlan {
  listingId: string;
  title: string;
  fileErrors: string[];
  fileWarnings: string[];
  rows: PlannedRow[];
  summary: { rows: number; ready: number; errors: number; skipped: number; warnings: number; tickets: number; amount: number; newGuests: number };
  /** What ticking "send booking confirmations" would do. */
  messages: { allowed: boolean; reason: string | null; guests: number; emails: number };
}

export interface ImportResult {
  importId: string;
  created: number;
  skipped: number;
  bookings: { line: number; id: string; code: string; name: string; phone: string }[];
  /** Guests being sent a confirmation (0 when the box was left unticked). */
  messaging: number;
  /** True when this import had already been done (the same request sent again). */
  repeated: boolean;
}

/** The event, when this member may record bookings for it. */
async function importTarget(ctx: HostContext, listingId: string): Promise<{ listing: Listing; tpl: JourneyTemplate }> {
  assertOperate(ctx);
  if (!canEditBookings(ctx)) throw forbidden("Your role doesn't include “Record and change bookings”. Ask the owner.");
  const { listings } = await hostTargets(ctx);
  const listing = listings.find((l) => l.id === listingId);
  if (!listing) throw notFound("Event not found");
  const tpl = await repo.templates.byId(listing.templateId);
  if (!tpl || tpl.bookingMode === "none") throw badRequest("This event doesn't take bookings, so there is nothing to import into");
  return { listing, tpl };
}

type Inv = ListingInventory;
type Catalog = SheetCatalog & { festival: boolean; inv: Inv };

function dayName(s: Inv["sessions"][number]) {
  return s.label?.trim() || formatDate(istParts(new Date(s.startsAt)).ymd, true);
}

function catalogOf(listing: Listing, inv: Inv): Catalog {
  const festival = isFestival(listing);
  const sessions = inv.sessions;
  // A multi-day event's own tickets (entry, add-ons, passes); a plain event's standard tickets.
  const tickets = inv.tickets.filter((t) => (festival ? t.kind !== "standard" : t.kind === "standard"));
  const dayOf = (sid: string | null) => (sid ? sessions.find((s) => s.id === sid) : undefined);
  const columns = ticketColumns(tickets.map((t) => ({ name: t.name, dayLabel: !t.isPass && dayOf(t.sessionId) ? dayName(dayOf(t.sessionId)!) : null })));
  return {
    festival,
    inv,
    multiDay: festival,
    needsDate: !festival && sessions.length > 1 && tickets.some((t) => !t.isPass && !t.sessionId),
    tickets: tickets.map((t, i) => ({
      id: t.id,
      column: columns[i],
      name: t.name,
      kind: t.kind,
      sessionId: t.isPass ? null : t.sessionId,
      isPass: t.isPass || t.kind === "pass",
      // Sold elsewhere at its listed price: the counter price for an item only sold at the venue.
      price: festival ? festivalUnitPrice(t, t.channel === "counter" ? "counter" : "online") : t.price,
    })),
    sessions: sessions.map((s) => {
      const p = istParts(new Date(s.startsAt));
      return { id: s.id, label: s.label ?? "", startsAt: s.startsAt, endsAt: s.endsAt, ymd: p.ymd, hm: `${String(Math.floor(p.mins / 60)).padStart(2, "0")}:${String(p.mins % 60).padStart(2, "0")}` };
    }),
  };
}

async function loadCatalog(listing: Listing, now: Date) {
  const inv = (await loadInventory([listing], now)).get(listing.id)!;
  const catalog = catalogOf(listing, inv);
  if (!catalog.tickets.length) throw badRequest("This event has no tickets yet. Add tickets before importing bookings.");
  if (!catalog.sessions.length) throw badRequest("This event has no dates yet. Add a date before importing bookings.");
  return catalog;
}

/** The empty sheet for this event, with a column for each of its tickets. */
export async function importTemplate(ctx: HostContext, listingId: string, now = new Date()) {
  const { listing } = await importTarget(ctx, listingId);
  const catalog = await loadCatalog(listing, now);
  return { csv: templateCsv(catalog), filename: `${listing.slug || "event"}-bookings.csv` };
}

/** The same row in any upload: who, what, how much, from where, with which reference. */
function rowFingerprint(listingId: string, r: { phone: string; lines: { ticketTypeId: string; qty: number }[]; amount: number; source: string | null; reference: string | null }) {
  const what = [...r.lines].sort((a, b) => a.ticketTypeId.localeCompare(b.ticketTypeId)).map((l) => `${l.ticketTypeId}x${l.qty}`).join(",");
  return createHash("sha256").update([listingId, r.phone, what, r.amount.toFixed(2), norm(r.source ?? ""), (r.reference ?? "").toLowerCase()].join("|")).digest("hex").slice(0, 40);
}
const refKey = (source: string | null, reference: string) => `${norm(source ?? "")}|${reference.toLowerCase()}`;

interface Built {
  row: PlannedRow;
  sheet: SheetRow;
  items: BookingItem[];
  startsAt: string;
  endsAt: string;
  fingerprint: string;
}

async function plan(listing: Listing, catalog: Catalog, csv: string, defaults: ImportDefaults, now: Date): Promise<{ plan: ImportPlan; built: Built[] }> {
  const read = readBookingSheet(csv, catalog);
  const settings = hostSettings((await repo.hosts.byId(listing.hostId))!);
  const out: ImportPlan = {
    listingId: listing.id,
    title: listing.title,
    fileErrors: read.fileErrors,
    fileWarnings: read.fileWarnings,
    rows: [],
    summary: { rows: 0, ready: 0, errors: 0, skipped: 0, warnings: 0, tickets: 0, amount: 0, newGuests: 0 },
    messages: { allowed: false, reason: null, guests: 0, emails: 0 },
  };
  if (read.fileErrors.length) return { plan: out, built: [] };

  const { inv } = catalog;
  const ticket = (id: string) => inv.tickets.find((t) => t.id === id)!;
  const session = (id: string) => inv.sessions.find((s) => s.id === id)!;
  const first = inv.sessions[0];
  const last = inv.sessions[inv.sessions.length - 1];

  // What this event already has: bookings imported before (to skip), and bookings per mobile number.
  const existing = (await repo.bookings.listForTargets([listing.id], [])).filter((b) => b.listingId === listing.id);
  const byRef = new Map<string, Booking>();
  const byRow = new Map<string, Booking>();
  const byPhone = new Map<string, Booking>();
  for (const b of existing) {
    if (b.status === "cancelled" || b.status === "expired") continue;
    if (b.externalRef) byRef.set(refKey(b.soldVia ?? null, b.externalRef), b);
    if (b.importRow) byRow.set(b.importRow, b);
    if (b.attendee?.phone && ENTITLED.includes(b.status) && !byPhone.has(b.attendee.phone)) byPhone.set(b.attendee.phone, b);
  }

  // Entry each mobile number gets from the whole file (a pass, or entry for these days), for "an add-on needs entry".
  const fileEntry = new Map<string, { pass: boolean; days: Set<string> }>();
  for (const r of read.rows) {
    if (!r.phone) continue;
    const e = fileEntry.get(r.phone) ?? { pass: false, days: new Set<string>() };
    for (const l of r.tickets) {
      const t = ticket(l.ticketTypeId);
      if (passAdmits(t)) e.pass = true;
      if (t.kind === "entry" && t.sessionId) e.days.add(t.sessionId);
    }
    fileEntry.set(r.phone, e);
  }
  const accounts = new Map<string, string | null>();
  const helds = new Map<string, Awaited<ReturnType<typeof heldEntry>>>();
  const accountOf = async (phone: string) => {
    if (!accounts.has(phone)) accounts.set(phone, (await repo.users.byPhone(phone))?.id ?? null);
    return accounts.get(phone)!;
  };

  // Stock left, used up row by row.
  const left = new Map(inv.tickets.map((t) => [t.id, t.remaining]));
  const seatsLeft = new Map(inv.sessions.map((s) => [s.id, s.remaining]));
  const ticketsCarryInventory = inv.tickets.some((t) => t.qty < UNLIMITED);
  const built: Built[] = [];

  for (const sheet of read.rows) {
    const errors = [...sheet.errors];
    const warnings = [...sheet.warnings];
    const source = sheet.source ?? defaults.source?.trim() ?? null;
    const items: BookingItem[] = [];
    let listTotal = 0;

    for (const l of sheet.tickets) {
      const t = ticket(l.ticketTypeId);
      const col = catalog.tickets.find((c) => c.id === t.id)!;
      const isPass = col.isPass;
      // The day a ticket is for: its own day (multi-day events), the row's date (plain events), none for a pass.
      const day = isPass ? null : catalog.festival ? (t.sessionId ? session(t.sessionId) : null) : sheet.sessionId ? session(sheet.sessionId) : inv.sessions.length === 1 ? first : null;
      if (!isPass && !day) continue; // the sheet reader already said the date is missing
      const startsAt = day ? day.startsAt : first.startsAt;
      const endsAt = day ? day.endsAt : last.endsAt;
      if (new Date(endsAt).getTime() <= now.getTime()) warnings.push(`${col.column}: ${day ? `${dayName(day)} has` : "the event has"} already ended`);

      // Stock, counting the rows above.
      const have = left.get(t.id) ?? 0;
      if (have < UNLIMITED) {
        if (l.qty > have) errors.push(have === 0 ? `${col.column} is sold out` : `Only ${have} × ${col.column} left (counting the rows above)`);
        left.set(t.id, Math.max(0, have - l.qty));
      }
      if (!catalog.festival && day && !isPass && !ticketsCarryInventory) {
        const seats = seatsLeft.get(day.id) ?? 0;
        if (seats < UNLIMITED) {
          if (l.qty > seats) errors.push(seats === 0 ? `${dayName(day)} is full` : `Only ${seats} places left on ${dayName(day)} (counting the rows above)`);
          seatsLeft.set(day.id, Math.max(0, seats - l.qty));
        }
      }

      // An add-on needs entry for its day: in this file for the same mobile, or a booking they already have.
      if (catalog.festival && t.kind === "addon" && day && sheet.phone) {
        const inFile = fileEntry.get(sheet.phone);
        let ok = !!inFile && (inFile.pass || inFile.days.has(day.id));
        if (!ok) {
          const uid = await accountOf(sheet.phone);
          if (uid) {
            if (!helds.has(uid)) helds.set(uid, await heldEntry(listing.id, uid));
            const held = helds.get(uid)!;
            ok = held.pass || held.entryDays.includes(day.id);
          }
        }
        if (!ok) errors.push(`${col.column} needs entry for ${dayName(day)}: add that day's entry or a pass to this row (or another row for the same mobile)`);
      }

      items.push({
        ticketTypeId: t.id,
        sessionId: day?.id ?? null,
        resourceId: null,
        startsAt,
        endsAt,
        label: catalog.festival && day ? `${t.name} · ${day.label}` : t.name,
        qty: l.qty,
        unitPrice: col.price,
      });
      listTotal += l.qty * col.price;
    }

    // What was paid and how.
    let payment: ImportPayment = sheet.payment ?? defaults.payment ?? "online";
    let amount = payment === "complimentary" ? 0 : sheet.amount ?? r2(listTotal);
    if (amount === 0 && !sheet.payment && !defaults.payment) payment = "complimentary";
    if (payment === "complimentary") amount = 0;
    // Spread the amount over the lines, so the lines still add up to it.
    const qtyAll = items.reduce((s, i) => s + i.qty, 0);
    for (const i of items) i.unitPrice = listTotal > 0 ? r2((i.unitPrice * amount) / listTotal) : qtyAll ? r2(amount / qtyAll) : 0;

    const startsAt = items.map((i) => i.startsAt!).sort()[0] ?? first.startsAt;
    const endsAt = items.map((i) => i.endsAt!).sort().at(-1) ?? last.endsAt;
    const fingerprint = sheet.phone ? rowFingerprint(listing.id, { phone: sheet.phone, lines: sheet.tickets, amount, source, reference: sheet.reference }) : "";

    // Imported before: skip it.
    let skipped: PlannedRow["skipped"] = null;
    const sameRef = sheet.reference ? byRef.get(refKey(source, sheet.reference)) : undefined;
    const sameRow = fingerprint ? byRow.get(fingerprint) : undefined;
    if (sameRef) skipped = { code: sameRef.code, why: `${source ? `${source} ` : ""}reference ${sheet.reference} is already booking ${sameRef.code}` };
    else if (sameRow) skipped = { code: sameRow.code, why: `This row was imported before as booking ${sameRow.code}` };

    if (!skipped && sheet.phone && byPhone.has(sheet.phone)) {
      const b = byPhone.get(sheet.phone)!;
      warnings.push(`This mobile number already has booking ${b.code} for this event${b.importId ? " (imported)" : ""}: this adds another one`);
    }
    if (!skipped && sheet.phone && !(await accountOf(sheet.phone))) out.summary.newGuests++;

    const status: RowStatus = skipped ? "skip" : errors.length ? "error" : "ready";
    const row: PlannedRow = {
      line: sheet.line,
      status,
      name: sheet.name,
      phone: sheet.phone,
      email: sheet.email,
      lines: items.map((i) => ({ ticketTypeId: i.ticketTypeId!, label: i.label, qty: i.qty })),
      date: !catalog.festival && sheet.sessionId ? dayName(session(sheet.sessionId)) : null,
      amount,
      payment,
      source,
      reference: sheet.reference,
      notes: sheet.notes,
      errors: skipped ? [] : errors,
      warnings: skipped ? [] : warnings,
      skipped,
    };
    out.rows.push(row);
    if (status === "ready") built.push({ row, sheet, items, startsAt, endsAt, fingerprint });
  }

  const s = out.summary;
  s.rows = out.rows.length;
  s.ready = out.rows.filter((r) => r.status === "ready").length;
  s.errors = out.rows.filter((r) => r.status === "error").length;
  s.skipped = out.rows.filter((r) => r.status === "skip").length;
  s.warnings = out.rows.filter((r) => r.status === "ready" && r.warnings.length).length;
  s.tickets = built.reduce((n, b) => n + b.items.reduce((m, i) => m + i.qty, 0), 0);
  s.amount = r2(built.reduce((n, b) => n + b.row.amount, 0));

  const gm = settings.guestMessages;
  out.messages = {
    allowed: gm.enabled && gm.forHostBookings,
    reason: !gm.enabled ? "Guest messages are switched off in your settings." : !gm.forHostBookings ? "Messages for bookings your team records are switched off in your settings." : null,
    guests: s.ready,
    emails: built.filter((b) => b.row.email).length,
  };
  return { plan: out, built };
}

/** Check a filled-in sheet: every row with what it books, and any errors and warnings. Changes nothing. */
export async function checkImport(ctx: HostContext, listingId: string, input: { csv: string; defaults: ImportDefaults }, now = new Date()): Promise<ImportPlan> {
  const { listing } = await importTarget(ctx, listingId);
  const catalog = await loadCatalog(listing, now);
  return (await plan(listing, catalog, input.csv, input.defaults, now)).plan;
}

export interface ImportInput {
  csv: string;
  fileName: string;
  defaults: ImportDefaults;
  /** Made by the browser once per checked file: the same import sent twice is only done once. */
  importId: string;
  /** The counts the organiser saw: if the file now checks differently, nothing is imported. */
  expect: { ready: number; amount: number };
  acceptWarnings: boolean;
  notify: boolean;
}

/**
 * Import every ready row as a confirmed booking, all or none. Refuses (and imports nothing) when any row
 * has an error, when warnings weren't accepted, or when the counts differ from what was checked.
 */
export async function importBookings(ctx: HostContext, listingId: string, input: ImportInput, now = new Date()): Promise<ImportResult> {
  const { listing } = await importTarget(ctx, listingId);

  const done = async (): Promise<ImportResult | null> => {
    const already = (await repo.bookings.listForTargets([listing.id], [])).filter((b) => b.importId === input.importId);
    if (!already.length) return null;
    // The sheet line each came from is in its "created" history entry.
    const bookings = await Promise.all(
      already.map(async (b) => {
        const created = (await repo.bookingEvents.listByBooking(b.id)).find((e) => e.kind === "created");
        return resultRow(b, Number((created?.data as { line?: number } | undefined)?.line ?? 0));
      }),
    );
    return { importId: input.importId, created: already.length, skipped: 0, bookings: bookings.sort((a, b) => a.line - b.line), messaging: 0, repeated: true };
  };
  const earlier = await done();
  if (earlier) return earlier;
  await rateLimit(`import:${ctx.user.id}`, 20, 60 * 60_000, "That's a lot of imports in an hour. Please wait a little.", now);

  let created: { booking: Booking; row: PlannedRow }[] = [];
  let skippedRows = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await repo.transaction(async () => {
        const catalog = await loadCatalog(listing, now);
        const { plan: p, built } = await plan(listing, catalog, input.csv, input.defaults, now);
        if (p.fileErrors.length || p.summary.errors) throw new ServiceError(400, "import_errors", "Some rows have errors. Fix them in the file and check it again.", { plan: p });
        if (!p.summary.ready) throw badRequest(p.summary.skipped ? "Every row in this file has already been imported." : "There are no rows to import.");
        if (p.summary.ready !== input.expect.ready || Math.abs(p.summary.amount - input.expect.amount) > 0.005)
          throw conflict("Something changed since you checked the file (tickets sold, or rows imported). Check it again.", "import_changed");
        if (p.summary.warnings && !input.acceptWarnings) throw badRequest("Some rows have warnings. Read them and tick that they're fine.");
        const codes = new Set<string>();
        const out: { booking: Booking; row: PlannedRow }[] = [];
        for (const b of built) {
          let code = "LCL" + randomCode(6);
          while (codes.has(code)) code = "LCL" + randomCode(6);
          codes.add(code);
          const r = b.row;
          const user = await guestAccount(ctx, { name: r.name, phone: r.phone! });
          const booking = await repo.bookings.insert({
            id: "bk_" + code,
            code,
            userId: user.id,
            couponCode: null,
            attendee: { name: r.name, phone: r.phone!, ...(r.email ? { email: r.email } : {}), answers: {} },
            holdExpiresAt: null,
            createdAt: now.toISOString(),
            paymentRef: null,
            source: "host",
            paymentMethod: r.payment,
            notes: r.notes,
            createdBy: ctx.user.id,
            kind: "listing",
            listingId: listing.id,
            venueId: null,
            cityId: listing.cityId,
            title: listing.title,
            venueName: listing.venueName ?? "Venue to be shared",
            status: "confirmed",
            items: b.items,
            price: hostPrice(r.amount),
            startsAt: b.startsAt,
            endsAt: b.endsAt,
            amountDue: 0,
            soldVia: r.source,
            externalRef: r.reference,
            importId: input.importId,
            importRow: b.fingerprint,
          } as Booking);
          if (r.amount > 0 && (r.payment === "cash" || r.payment === "upi" || r.payment === "card"))
            await repo.payments.insert({ id: newId("pay"), bookingId: booking.id, provider: "offline", method: r.payment, status: "success", amount: r.amount, ref: "", createdAt: now.toISOString() });
          await repo.bookingEvents.insert({
            id: newId("be"),
            bookingId: booking.id,
            kind: "created",
            actorUserId: ctx.user.id,
            actorRole: "host",
            data: { source: "import", importId: input.importId, fileName: input.fileName.slice(0, 120), line: r.line, soldVia: r.source, reference: r.reference, paymentMethod: r.payment, price: r.amount },
            createdAt: now.toISOString(),
          });
          out.push({ booking, row: r });
        }
        return { out, skipped: p.summary.skipped };
      });
      created = res.out;
      skippedRows = res.skipped;
      break;
    } catch (e) {
      // A booking code already taken (astronomically rare) or a double submit racing this one.
      const msg = String((e as Error).message);
      if (attempt < 2 && /unique|duplicate/i.test(msg)) {
        const raced = await done();
        if (raced) return raced;
        continue;
      }
      throw e;
    }
  }

  for (const c of created) await grantEntitlements(c.booking.id);
  const ids = created.map((c) => c.booking.id);
  const allowed = hostSettings(ctx.host).guestMessages;
  const messaging = input.notify && allowed.enabled && allowed.forHostBookings ? ids.length : 0;
  if (messaging) void sendConfirmations(ids);
  return {
    importId: input.importId,
    created: created.length,
    skipped: skippedRows,
    bookings: created.map((c) => resultRow(c.booking, c.row.line)),
    messaging,
    repeated: false,
  };
}

/** Booking confirmations to the guests (SMS or WhatsApp, and email when given), a few at a time. Never to the team. */
export async function sendConfirmations(bookingIds: string[], batch = 5) {
  for (let i = 0; i < bookingIds.length; i += batch) {
    await Promise.all(bookingIds.slice(i, i + batch).map((id) => queueNotification(id, "confirmed", { actor: "host", host: false })));
  }
}

function resultRow(b: Booking, line: number) {
  return { line, id: b.id, code: b.code, name: b.attendee?.name ?? "", phone: b.attendee?.phone ?? "" };
}

