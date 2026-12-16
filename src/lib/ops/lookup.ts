/**
 * What staff type or scan to find a guest, read the same way everywhere: every staff-portal screen, the
 * organiser's check-in page, the handheld scanner, the camera, and the server routes behind them. One set of
 * rules, so a screen and its server can't disagree about what a booking ID or a mobile number is.
 *
 * A booking ID (emails call the code that; `LCL8VJYWE`), in any of the forms a guest or a scanner can produce:
 * - the code itself, any case, spaces ignored: `LCL8VJYWE`, `lcl 8vj ywe`;
 * - the ticket QR's payload: `LOCAL:LCL8VJYWE`;
 * - the booking's id: `bk_LCL8VJYWE`, or `bk-LCL8VJYWE` as page addresses show it (lib/url-id.ts);
 * - a link to a booking page, from any host: `https://tonite.in/book/done/bk-LCL8VJYWE`, `…/me/bookings/bk-LCL8VJYWE`
 *   (query string, `#…` and a trailing slash ignored). A link to anything else is not a booking ID.
 * Codes are minted as "LCL" + 6 (services/bookings.ts, host-ops.ts, festival/sales.ts, booking-import.ts); demo data
 * has "LCL" / "LCS" + 5. Any "LC" + 5 to 13 letters or digits is taken as one.
 *
 * A mobile number: 10 digits starting 6–9, with or without +91, 91, 0091 or a leading 0, spaces, dashes, dots or
 * brackets. Never anything with a letter in it.
 *
 * Card numbers are not read here. A card reader types hex or decimal, which can't start "LC", so a fast read
 * from the reader that is a booking ID is a ticket and anything else a card (lib/ops/reader.ts). A 10-digit read
 * from the reader is a card, never a mobile number: only a person types a number, and people type slowly.
 */

export type LookupQuery = { by: "code"; value: string } | { by: "phone"; value: string };

/** What to tell someone whose text is neither: the same words on every screen and from the server. */
export const LOOKUP_HINT = "Type a booking ID like LCL… or a 10-digit mobile number";

const CODE = /^LC[A-Z0-9]{5,13}$/;
const MOBILE = /^[6-9]\d{9}$/;
/** The last path segment of a booking page: the booking's id. */
const BOOKING_PAGE = /(?:^|\/)(?:book\/(?:done|pay)|me\/bookings)\/([^/]+)\/?$/i;

/** A booking ID as stored (upper case), from any form above; null when the text isn't one. */
export function bookingCodeOf(raw: string): string | null {
  let text = raw.trim();
  if (text.includes("/")) {
    const page = BOOKING_PAGE.exec(text.replace(/[?#].*$/, ""));
    if (!page) return null;
    text = page[1];
  }
  const code = text.replace(/\s+/g, "").toUpperCase().replace(/^LOCAL:/, "").replace(/^BK[-_]/, "");
  return CODE.test(code) ? code : null;
}

/** A 10-digit mobile number from what was typed ("+91 98765-43210" → "9876543210"); null when it isn't one. */
export function mobileOf(raw: string): string | null {
  const text = raw.trim();
  if (!/^[+\d\s().-]+$/.test(text)) return null;
  let digits = text.replace(/\D/g, "");
  // One country or trunk prefix at a time, only while too long: "+91 0 98765 43210" works, and a number that itself
  // starts 91 keeps it ("+91 91987 65432" → "9198765432").
  while (digits.length > 10) {
    const shorter = digits.replace(/^(?:0091|91|0)/, "");
    if (shorter === digits) break;
    digits = shorter;
  }
  return MOBILE.test(digits) ? digits : null;
}

/** A 10-digit mobile number exactly as the forms keep it (digits only). */
export const isMobile = (p: string | null | undefined): p is string => !!p && MOBILE.test(p);

/** What staff typed or scanned: a booking ID, a mobile number, or neither (null: show `LOOKUP_HINT`). */
export function readQuery(raw: string): LookupQuery | null {
  const code = bookingCodeOf(raw);
  if (code) return { by: "code", value: code };
  const phone = mobileOf(raw);
  return phone ? { by: "phone", value: phone } : null;
}

/**
 * For the server only, after `readQuery` found neither: text that could still be a stored booking code made some
 * other way (an old booking, test data), cleaned like a code. The server looks it up exactly and answers
 * with `LOOKUP_HINT` when there is no such booking, so this never widens what a screen accepts.
 */
export function storedCodeOf(raw: string): string | null {
  const code = raw.replace(/\s+/g, "").toUpperCase().replace(/^LOCAL:/, "").replace(/^BK[-_]/, "");
  return /^[A-Z0-9]{3,24}$/.test(code) ? code : null;
}
