import type { FeedItem } from "../events/feed";

/** RFC 5545 TEXT escaping. */
function text(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold content lines to 75 octets (continuation lines start with a space). */
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines lose one octet to the leading space
    if (curBytes + n > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** 20261206T143000Z */
const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** One VEVENT per session (each item carries up to 20 sessions in range), capped at `max` events. */
export function toICalendar(items: FeedItem[], opts: { name: string; domain: string; now: Date; max: number }) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${text(opts.domain)}//public events feed//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${text(opts.name)}`,
    "X-WR-TIMEZONE:Asia/Kolkata",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];
  const stamp = utc(opts.now.toISOString());
  let n = 0;
  outer: for (const it of items) {
    for (const s of it.sessions) {
      if (n++ >= opts.max) break outer;
      const desc = [it.summary, `${it.price.label}${s.soldOut ? " (sold out)" : ""}`, `Host: ${it.host.name}`, it.bookingUrl ? `Book: ${it.bookingUrl}` : null, it.url]
        .filter(Boolean)
        .join("\n");
      lines.push(
        "BEGIN:VEVENT",
        `UID:${s.id}@${opts.domain}`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${utc(s.start)}`,
        `DTEND:${utc(s.end)}`,
        `SUMMARY:${text(it.title)}`,
        `LOCATION:${text([it.venue.name, it.venue.address].filter(Boolean).join(", "))}`,
        `GEO:${it.venue.lat};${it.venue.lng}`,
        `DESCRIPTION:${text(desc)}`,
        `URL:${it.url}`,
        `CATEGORIES:${text(it.category.label)}`,
        "STATUS:CONFIRMED",
        "TRANSP:OPAQUE",
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
