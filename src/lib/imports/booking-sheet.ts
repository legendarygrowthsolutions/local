import { parseCsv, toCsv } from "./csv";

/**
 * The bookings sheet an organiser fills in to bring in tickets sold elsewhere (another site, the box office,
 * a sponsor's guest list). One row is one booking: the guest's name and mobile number, how many of each ticket
 * (one column per ticket, per day for a multi-day event), and optionally what was paid, how, where it was
 * sold and that site's order number.
 *
 * This file only reads the sheet and checks each row on its own. What depends on the event's bookings (stock,
 * the same order imported before, entry for an add-on) is checked by services/booking-import.ts.
 */

export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_TICKETS_PER_CELL = 500;

export type ImportPayment = "online" | "cash" | "upi" | "card" | "complimentary";
export const IMPORT_PAYMENT_LABEL: Record<ImportPayment, string> = {
  online: "Paid online where it was sold",
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  complimentary: "Free",
};

export interface SheetTicket {
  id: string;
  /** The column heading in the template: "Entry · Day 1", "Season Pass". */
  column: string;
  name: string;
  kind: string;
  sessionId: string | null;
  isPass: boolean;
  /** What one costs when the sheet gives no amount (rupees). */
  price: number;
}

export interface SheetSession {
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
  /** India date and time of the start: "2026-12-15", "19:00". */
  ymd: string;
  hm: string;
}

export interface SheetCatalog {
  tickets: SheetTicket[];
  sessions: SheetSession[];
  /** A one-date-per-booking event with more than one date: a row says which date. */
  needsDate: boolean;
  /** A multi-day event: one booking can hold tickets for several days. */
  multiDay: boolean;
}

export interface SheetRow {
  /** Line in the file, counting the heading as line 1. */
  line: number;
  name: string;
  phone: string | null;
  email: string | null;
  /** The date this booking is for (plain events with several dates); null = from the tickets. */
  sessionId: string | null;
  tickets: { ticketTypeId: string; qty: number }[];
  amount: number | null;
  payment: ImportPayment | null;
  source: string | null;
  reference: string | null;
  notes: string | null;
  errors: string[];
  warnings: string[];
}

export interface SheetRead {
  rows: SheetRow[];
  /** Problems with the whole file: nothing can be imported until they are fixed. */
  fileErrors: string[];
  fileWarnings: string[];
  /** Headings that aren't part of the template; their cells are not imported. */
  ignoredColumns: string[];
}

type Field = "name" | "mobile" | "email" | "date" | "amount" | "payment" | "source" | "reference" | "notes";

export const FIELD_HEADING: Record<Field, string> = {
  name: "Name",
  mobile: "Mobile",
  email: "Email",
  date: "Date",
  amount: "Amount paid",
  payment: "Payment",
  source: "Source",
  reference: "Reference",
  notes: "Notes",
};

/** Other headings people use for the same thing (compared after `norm`). */
const ALIASES: Record<Field, string[]> = {
  name: ["name", "guest name", "full name", "customer name", "customer", "guest", "attendee", "attendee name"],
  mobile: ["mobile", "mobile number", "mobile no", "phone", "phone number", "phone no", "contact", "contact number", "whatsapp", "whatsapp number"],
  email: ["email", "email address", "e mail", "email id"],
  date: ["date", "day", "show", "show date", "event date", "session"],
  amount: ["amount paid", "amount", "paid", "total", "price paid", "amount rs", "amount inr", "amount ₹", "amount paid ₹", "amount paid rs"],
  payment: ["payment", "payment method", "payment mode", "paid by", "mode of payment"],
  source: ["source", "sold via", "sold on", "sold through", "platform"],
  reference: ["reference", "ref", "order id", "order number", "order no", "booking reference", "transaction id", "external id"],
  notes: ["notes", "note", "remarks", "remark", "comments", "comment"],
};

/**
 * Headings compared loosely: case, separators ("·", "-", "|") and stray punctuation don't matter, so a "·" that a
 * spreadsheet saved as something else still matches. Letters of any script count (ticket names can be in Hindi).
 */
export const norm = (s: string) =>
  s
    .normalize("NFC")
    .toLowerCase()
    // "Â·" is how "·" ends up when a UTF-8 file was opened as Windows text and saved again.
    .replace(/â(?=[·\u00a0])/g, "")
    .replace(/[·•|–—\-_/:.()[\]]/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}₹ ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The sheet's headings, in order: who, then one column per ticket, then money and where it came from. */
export function templateColumns(catalog: SheetCatalog): string[] {
  return [
    FIELD_HEADING.name,
    FIELD_HEADING.mobile,
    FIELD_HEADING.email,
    ...(catalog.needsDate ? [FIELD_HEADING.date] : []),
    ...catalog.tickets.map((t) => t.column),
    FIELD_HEADING.amount,
    FIELD_HEADING.payment,
    FIELD_HEADING.source,
    FIELD_HEADING.reference,
    FIELD_HEADING.notes,
  ];
}

/** The empty sheet to download: headings only, so nothing in it can be imported by mistake. */
export function templateCsv(catalog: SheetCatalog): string {
  return toCsv([templateColumns(catalog)]);
}

/** "Entry · Day 1" for a ticket of one day of a multi-day event, else the ticket's name; repeats get " (2)". */
export function ticketColumns<T extends { name: string; dayLabel: string | null }>(tickets: T[]): string[] {
  const seen = new Map<string, number>();
  return tickets.map((t) => {
    const base = t.dayLabel ? `${t.name} · ${t.dayLabel}` : t.name;
    const n = (seen.get(norm(base)) ?? 0) + 1;
    seen.set(norm(base), n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

const EXCEL_SHORTENED = /^\d(\.\d+)?e\+?\d+$/i;

/** A 10-digit Indian mobile number from what people type: +91, 91, a leading 0, spaces, dashes, "98765 43210.0". */
export function readMobile(raw: string): { phone: string } | { error: string } | null {
  const v = raw.trim();
  if (!v) return null;
  if (EXCEL_SHORTENED.test(v)) return { error: `Excel shortened the mobile number to ${v}. Format the Mobile column as Text and type the numbers again.` };
  let digits = v.replace(/\.0+$/, "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? { phone: digits } : { error: `“${v}” isn't a 10-digit mobile number` };
}

/** A whole number of tickets; blank = none. */
export function readQty(raw: string): number | { error: string } {
  const v = raw.trim();
  if (!v) return 0;
  const n = Number(v.replace(/\.0+$/, ""));
  if (!Number.isInteger(n) || n < 0) return { error: `“${v}” isn't a number of tickets` };
  if (n > MAX_TICKETS_PER_CELL) return { error: `${n} tickets is more than ${MAX_TICKETS_PER_CELL} in one row` };
  return n;
}

/** Rupees: "₹1,200", "Rs. 1200.50", "1200". Blank = not given. */
export function readAmount(raw: string): number | null | { error: string } {
  const v = raw.trim();
  if (!v) return null;
  const n = Number(v.replace(/^(₹|rs\.?|inr)\s*/i, "").replace(/[,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return { error: `“${v}” isn't an amount in rupees` };
  if (n > 10_00_000) return { error: `₹${n} is more than one booking can be` };
  return Math.round(n * 100) / 100;
}

const PAYMENT_WORDS: [ImportPayment, string[]][] = [
  ["online", ["online", "paid online", "paid", "prepaid", "website", "app", "gateway", "netbanking", "net banking"]],
  ["cash", ["cash"]],
  ["upi", ["upi", "gpay", "google pay", "phonepe", "phone pe", "paytm", "bhim"]],
  ["card", ["card", "debit card", "credit card", "pos", "swipe"]],
  ["complimentary", ["free", "complimentary", "comp", "comps", "guest list", "guestlist", "invite"]],
];

export function readPayment(raw: string): ImportPayment | null | { error: string } {
  const v = norm(raw);
  if (!v) return null;
  for (const [method, words] of PAYMENT_WORDS) if (words.includes(v)) return method;
  return { error: `Payment “${raw.trim()}” isn't one of: online, cash, UPI, card, free` };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** The date of a row of a plain event with several dates: a date ("15/12/2026", "2026-12-15", "15 Dec"), the date's label, and a time when one date has several shows. */
export function readSession(raw: string, sessions: SheetSession[]): { sessionId: string } | { error: string } | null {
  const v = raw.trim();
  if (!v) return null;
  const byLabel = sessions.filter((s) => s.label && norm(s.label) === norm(v));
  if (byLabel.length === 1) return { sessionId: byLabel[0].id };

  const timeMatch = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*$|(\d{1,2}):(\d{2})\s*$/i.exec(v);
  let hm: string | null = null;
  let datePart = v;
  if (timeMatch) {
    let h = Number(timeMatch[1] ?? timeMatch[4]);
    const m = Number(timeMatch[2] ?? timeMatch[5] ?? 0);
    const ap = timeMatch[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    hm = `${pad(h)}:${pad(m)}`;
    datePart = v.slice(0, timeMatch.index).replace(/[,\s]+$/, "");
  }
  const years = [...new Set(sessions.map((s) => s.ymd.slice(0, 4)))];
  const candidates: string[] = [];
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(datePart))) candidates.push(`${m[1]}-${pad(+m[2])}-${pad(+m[3])}`);
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(datePart))) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    candidates.push(`${y}-${pad(+m[2])}-${pad(+m[1])}`, `${y}-${pad(+m[1])}-${pad(+m[2])}`); // day first (India), then month first
  } else if ((m = /^(\d{1,2})\s*([a-z]{3,9})\.?,?\s*(\d{4})?$/i.exec(datePart)) || (m = /^([a-z]{3,9})\.?\s*(\d{1,2}),?\s*(\d{4})?$/i.exec(datePart))) {
    const [day, mon] = /^\d/.test(m[1]) ? [+m[1], m[2]] : [+m[2], m[1]];
    const mi = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
    if (mi >= 0) for (const y of m[3] ? [m[3]] : years) candidates.push(`${y}-${pad(mi + 1)}-${pad(day)}`);
  }
  for (const ymd of candidates) {
    const onDay = sessions.filter((s) => s.ymd === ymd);
    if (!onDay.length) continue;
    const pick = hm ? onDay.filter((s) => s.hm === hm) : onDay;
    if (pick.length === 1) return { sessionId: pick[0].id };
    if (!hm) return { error: `${onDay.length} shows on that date: add the time, e.g. “${v} ${onDay[0].hm}”` };
    return { error: `No show at ${hm} on that date (${onDay.map((s) => s.hm).join(", ")})` };
  }
  return { error: `“${v}” isn't one of this event's dates` };
}

const isBlank = (r: string[]) => r.every((c) => c.trim() === "");

/** Read the uploaded sheet against the event's tickets and dates. Pure: no database. */
export function readBookingSheet(text: string, catalog: SheetCatalog): SheetRead {
  const out: SheetRead = { rows: [], fileErrors: [], fileWarnings: [], ignoredColumns: [] };
  if (text.length > MAX_IMPORT_BYTES) {
    out.fileErrors.push("The file is larger than 2 MB. Split it into smaller files.");
    return out;
  }
  const all = parseCsv(text);
  const headerAt = all.findIndex((r) => !isBlank(r) && !r.find((c) => c.trim())!.trim().startsWith("#"));
  if (headerAt < 0) {
    out.fileErrors.push("The file is empty. Download the template, fill it in and upload it again.");
    return out;
  }
  const header = all[headerAt];

  // Which column is what.
  const fieldAt = new Map<Field, number>();
  const ticketAt = new Map<string, number>();
  header.forEach((h, i) => {
    const key = norm(h);
    if (!key) return;
    const field = (Object.keys(ALIASES) as Field[]).find((f) => ALIASES[f].includes(key));
    const ticket = catalog.tickets.find((t) => norm(t.column) === key);
    if (ticket) {
      if (ticketAt.has(ticket.id)) out.fileErrors.push(`Two columns are both “${ticket.column}”. Keep one.`);
      else ticketAt.set(ticket.id, i);
    } else if (field) {
      if (fieldAt.has(field)) out.fileErrors.push(`Two columns are both “${FIELD_HEADING[field]}”. Keep one.`);
      else fieldAt.set(field, i);
    } else out.ignoredColumns.push(h.trim());
  });
  if (!fieldAt.has("name")) out.fileErrors.push("There is no “Name” column. Use the headings from the template.");
  if (!fieldAt.has("mobile")) out.fileErrors.push("There is no “Mobile” column. Use the headings from the template.");
  if (!ticketAt.size) out.fileErrors.push("None of the columns is one of this event's tickets. Download the template again: it has a column for each ticket.");
  if (catalog.needsDate && !fieldAt.has("date") && [...ticketAt.keys()].some((id) => needsDate(catalog, id)))
    out.fileErrors.push("There is no “Date” column. This event has several dates, so each row needs one.");
  if (out.ignoredColumns.length)
    out.fileWarnings.push(
      `${out.ignoredColumns.length === 1 ? "This column isn't" : "These columns aren't"} in the template and won't be imported: ${out.ignoredColumns.map((c) => `“${c}”`).join(", ")}. If one is a ticket, download the template again: ticket names may have changed.`,
    );
  if (out.fileErrors.length) return out;

  const cell = (r: string[], i: number | undefined) => (i === undefined ? "" : (r[i] ?? "").trim());
  const lines = all.slice(headerAt + 1).map((cells, i) => ({ cells, line: headerAt + 2 + i }));
  const data = lines.filter(({ cells }) => !isBlank(cells) && !cells.find((c) => c.trim())!.trim().startsWith("#"));
  if (!data.length) {
    out.fileErrors.push("The file has headings but no rows. Add one row per booking.");
    return out;
  }
  if (data.length > MAX_IMPORT_ROWS) {
    out.fileErrors.push(`The file has ${data.length} rows; one import takes up to ${MAX_IMPORT_ROWS}. Split it into smaller files.`);
    return out;
  }

  for (const { cells, line } of data) {
    const row: SheetRow = { line, name: "", phone: null, email: null, sessionId: null, tickets: [], amount: null, payment: null, source: null, reference: null, notes: null, errors: [], warnings: [] };

    row.name = cell(cells, fieldAt.get("name")).replace(/\s+/g, " ");
    if (!row.name) row.errors.push("Name is missing");
    else if (row.name.length > 80) row.errors.push("Name is longer than 80 characters");

    const mobile = readMobile(cell(cells, fieldAt.get("mobile")));
    if (!mobile) row.errors.push("Mobile number is missing");
    else if ("error" in mobile) row.errors.push(mobile.error);
    else row.phone = mobile.phone;

    const email = cell(cells, fieldAt.get("email")).toLowerCase();
    if (email) {
      if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) row.errors.push(`“${email}” isn't an email address`);
      else row.email = email;
    }

    let badQty = false;
    for (const [id, i] of ticketAt) {
      const q = readQty(cell(cells, i));
      const t = catalog.tickets.find((x) => x.id === id)!;
      if (typeof q !== "number") {
        row.errors.push(`${t.column}: ${q.error}`);
        badQty = true;
      } else if (q > 0) row.tickets.push({ ticketTypeId: id, qty: q });
    }
    if (!row.tickets.length && !badQty) row.errors.push("No tickets: put how many under at least one ticket column");

    // A plain event's booking is for one date: from the Date column, or from tickets that are only for one date.
    if (catalog.needsDate || !catalog.multiDay) {
      const fixed = new Set(row.tickets.map((l) => catalog.tickets.find((t) => t.id === l.ticketTypeId)!).filter((t) => !t.isPass && t.sessionId).map((t) => t.sessionId!));
      const wantsDate = row.tickets.some((l) => needsDate(catalog, l.ticketTypeId));
      if (fixed.size > 1) row.errors.push("These tickets are for different dates: put each date in its own row");
      if (wantsDate) {
        const s = readSession(cell(cells, fieldAt.get("date")), catalog.sessions);
        if (!s) row.errors.push("Date is missing");
        else if ("error" in s) row.errors.push(s.error);
        else if (fixed.size === 1 && !fixed.has(s.sessionId)) row.errors.push("The date doesn't match the date of the tickets");
        else row.sessionId = s.sessionId;
      } else if (fixed.size === 1) row.sessionId = [...fixed][0];
    }

    const amount = readAmount(cell(cells, fieldAt.get("amount")));
    if (amount !== null && typeof amount === "object") row.errors.push(amount.error);
    else row.amount = amount;

    const payment = readPayment(cell(cells, fieldAt.get("payment")));
    if (payment !== null && typeof payment === "object") row.errors.push(payment.error);
    else row.payment = payment;
    if (row.payment === "complimentary" && (row.amount ?? 0) > 0) row.errors.push(`Payment says free but the amount is ₹${row.amount}`);

    const source = cell(cells, fieldAt.get("source")).replace(/\s+/g, " ");
    if (source.length > 60) row.errors.push("Source is longer than 60 characters");
    else row.source = source || null;

    const reference = cell(cells, fieldAt.get("reference"));
    if (EXCEL_SHORTENED.test(reference)) row.errors.push(`Excel shortened the reference to ${reference}. Format the Reference column as Text and type it again.`);
    else if (reference.length > 80) row.errors.push("Reference is longer than 80 characters");
    else row.reference = reference.replace(/\.0+$/, "") || null;

    const notes = cell(cells, fieldAt.get("notes"));
    if (notes.length > 300) row.errors.push("Notes are longer than 300 characters");
    else row.notes = notes || null;

    out.rows.push(row);
  }

  // The same order twice in one file, or one mobile number on several rows.
  const byRef = new Map<string, SheetRow>();
  const byPhone = new Map<string, SheetRow>();
  for (const row of out.rows) {
    if (row.reference) {
      const key = `${norm(row.source ?? "")}|${row.reference.toLowerCase()}`;
      const first = byRef.get(key);
      if (first) row.errors.push(`Same reference as line ${first.line}`);
      else byRef.set(key, row);
    }
    if (row.phone) {
      const first = byPhone.get(row.phone);
      if (first && !row.reference) row.warnings.push(`Same mobile number as line ${first.line}: this becomes a second booking`);
      else if (!first) byPhone.set(row.phone, row);
    }
  }
  return out;
}

/** A ticket that needs the row's Date: a plain event's ticket that is valid on any of its dates. */
function needsDate(catalog: SheetCatalog, ticketId: string) {
  if (!catalog.needsDate) return false;
  const t = catalog.tickets.find((x) => x.id === ticketId);
  return !!t && !t.isPass && !t.sessionId;
}
