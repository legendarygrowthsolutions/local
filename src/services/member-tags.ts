import "server-only";
import type { Booking, User, WalletCard } from "@/contracts";
import { phoneKey, tagLabel } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import { isSharedWalkIn } from "./festival/config";

/**
 * Member tags for exports and lists: who carries which tag, read once per organiser and joined in
 * memory, so a report with thousands of rows costs one query for its tags.
 *
 * A tag sits on a phone number (its last ten digits, see `phoneKey`) per organiser; the platform's own
 * tags sit under no organiser. Rows are matched to a person by phone:
 * - a booking: the number typed on it (`attendee.phone`), else its account's, unless that is the shared walk-in account;
 * - a tap card: its holder's number, else its account's (same rule), else its booking's.
 */

/** Phone (ten digits) → the tags it carries, as shown ("VIP", "Prime Member"), sorted. */
export type TagsByPhone = Map<string, string[]>;

/**
 * Every tag an organiser has given, by phone. `hostId: null` = the platform's own tags. With
 * `platform: true` the platform's tags are added to an organiser's, marked "(platform)" so the two
 * can be told apart (for admin exports that span organisers).
 */
export async function tagsByPhone(hostId: string | null, opts: { platform?: boolean } = {}): Promise<TagsByPhone> {
  const [own, platform] = await Promise.all([repo.discounts.tags.listByHost(hostId), opts.platform && hostId !== null ? repo.discounts.tags.listByHost(null) : Promise.resolve([])]);
  const out: TagsByPhone = new Map();
  const add = (phone: string, label: string) => {
    const key = phoneKey(phone);
    if (!key) return;
    const list = out.get(key) ?? [];
    if (!list.includes(label)) list.push(label);
    out.set(key, list);
  };
  for (const t of own) add(t.phone, tagLabel(t.tag));
  for (const t of platform) add(t.phone, `${tagLabel(t.tag)} (platform)`);
  for (const list of out.values()) list.sort((a, b) => a.localeCompare(b));
  return out;
}

/** The tags of one phone number, for a CSV cell: "Prime Member, VIP", or "" when none (or no number). */
export const tagsText = (tags: TagsByPhone, phone: string | null | undefined): string => {
  const key = phoneKey(phone);
  return key ? (tags.get(key) ?? []).join(", ") : "";
};

/** The same as a list (on-screen rows). */
export const tagsOf = (tags: TagsByPhone, phone: string | null | undefined): string[] => {
  const key = phoneKey(phone);
  return key ? [...(tags.get(key) ?? [])] : [];
};

/**
 * The phone numbers of these accounts, leaving out the shared walk-in account (it stands for many
 * people). One read per distinct account: the users table has no batch read.
 */
export async function accountPhones(userIds: Iterable<string | null | undefined>): Promise<Map<string, string>> {
  const ids = [...new Set([...userIds].filter((id): id is string => !!id))];
  const users = await Promise.all(ids.map((id) => repo.users.byId(id)));
  const out = new Map<string, string>();
  users.forEach((u: User | null) => {
    const key = u && !isSharedWalkIn(u) ? phoneKey(u.phone) : null;
    if (u && key) out.set(u.id, key);
  });
  return out;
}

/** The account ids whose phone `bookingPhone` / `cardPhone` may need: bookings and cards with no number of their own. */
export function accountsToLook(bookings: Iterable<Pick<Booking, "userId" | "attendee">>, cards: Iterable<Pick<WalletCard, "userId" | "holderPhone">> = []): string[] {
  const ids = new Set<string>();
  for (const b of bookings) if (!phoneKey(b.attendee?.phone) && b.userId) ids.add(b.userId);
  for (const c of cards) if (!phoneKey(c.holderPhone) && c.userId) ids.add(c.userId);
  return [...ids];
}

/** A booking's guest number: the one typed on it, else its account's (from `accountPhones`). */
export const bookingPhone = (b: Pick<Booking, "userId" | "attendee"> | null | undefined, accounts: Map<string, string>): string | null =>
  !b ? null : phoneKey(b.attendee?.phone) ?? accounts.get(b.userId) ?? null;

/** A card holder's number: the card's own, else its account's, else its booking's guest number. */
export const cardPhone = (card: Pick<WalletCard, "userId" | "holderPhone"> | null | undefined, accounts: Map<string, string>, booking?: Pick<Booking, "userId" | "attendee"> | null): string | null =>
  !card ? bookingPhone(booking, accounts) : phoneKey(card.holderPhone) ?? (card.userId ? accounts.get(card.userId) : undefined) ?? bookingPhone(booking, accounts);
