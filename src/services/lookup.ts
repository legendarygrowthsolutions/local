import "server-only";
import type { Booking } from "@/contracts";
import { phoneKey } from "@/lib/discounts/engine";
import { readQuery, storedCodeOf, type LookupQuery } from "@/lib/ops/lookup";
import { repo } from "@/repositories";
// From the file, not the folder's index (the festival services import host.ts, which imports this module).
import { isSharedWalkIn } from "./festival/config";

/**
 * A guest lookup as the server reads it (the box office, the gate, event stalls, food billing, the organiser's
 * check-in): the shared reading the screens use (lib/ops/lookup.ts), then, for text that is neither a booking ID nor
 * a mobile number, a booking stored under exactly that code (one made some other way: an old booking, test data).
 * Null = nothing to look up: the caller answers with `LOOKUP_HINT`.
 */
export async function readLookup(raw: string): Promise<LookupQuery | null> {
  const q = readQuery(raw);
  if (q) return q;
  const code = storedCodeOf(raw);
  return code && (await repo.bookings.byCode(code)) ? { by: "code", value: code } : null;
}

/**
 * The bookings a mobile number (10 digits) holds, in these statuses, that `keep` accepts: every booking of the account
 * with that number (never a shared walk-in account), and bookings made for that number under another account (a
 * friend who booked with it, a counter sale). Newest first.
 */
export async function bookingsForPhone(phone: string, statuses: Booking["status"][], keep: (b: Booking) => boolean): Promise<Booking[]> {
  const account = await repo.users.byPhone(phone);
  const accountId = account && !isSharedWalkIn(account) ? account.id : null;
  const found: Booking[] = [];
  // The search covers every listing (it matches the number on the booking and on its account), so read past the first
  // page: a regular with many bookings elsewhere must not hide the one asked about.
  for (let offset = 0, total = 1; offset < total && offset < 1000; offset += 100) {
    const page = await repo.bookings.search({ q: phone, statuses, offset, limit: 100 });
    total = page.total;
    found.push(...page.items.filter((b) => keep(b) && (phoneKey(b.attendee?.phone) === phone || (!!accountId && b.userId === accountId))));
    if (!page.items.length) break;
  }
  return found;
}
