import "server-only";
import { DEFAULT_WALLET, DEFAULT_WALLET_PAGE, ENTRY_ITEM_KEY, ENTRY_MODES, type EntryMode, type FestivalConfig, type FestivalSettings, type Listing, type Session, type TicketType, type User } from "@/contracts";
import { repo } from "@/repositories";
import { fromISO, istParts } from "@/lib/time";

/**
 * The switch every festival code path starts from. A listing is a festival only when
 * `listing.festival.enabled` is true; everything else keeps the plain ticket flow untouched.
 */

/** The listing's festival setup with defaults filled in, or null when it isn't a festival (unset or switched off). */
export function festivalOf(listing: Pick<Listing, "festival">): FestivalSettings | null {
  const f = listing.festival;
  if (!f?.enabled) return null;
  return fillFestival({ ...f, enabled: true });
}

/** A stored festival setup with every setting present (rows saved before a setting existed lack it). */
export function fillFestival(f: Partial<FestivalConfig> | null | undefined): FestivalSettings {
  const entryMode: EntryMode = (ENTRY_MODES as readonly string[]).includes(f?.entryMode ?? "") ? (f!.entryMode as EntryMode) : "qr";
  return { enabled: !!f?.enabled, wallet: { ...DEFAULT_WALLET, ...(f?.wallet ?? {}) }, entryMode, walletPage: { ...DEFAULT_WALLET_PAGE, ...(f?.walletPage ?? {}) } };
}

/**
 * The item keys that are admission at this event: those of its entry tickets (normally just "entry").
 * A card's dated purse for one of them is an entry credit for that day.
 */
export function entryItemKeys(tickets: Pick<TicketType, "kind" | "itemKey">[]): string[] {
  const keys = new Set<string>([ENTRY_ITEM_KEY]);
  for (const t of tickets) if (t.kind === "entry" && t.itemKey) keys.add(t.itemKey);
  return [...keys];
}

export const isFestival = (listing: Pick<Listing, "festival">) => festivalOf(listing) !== null;

/**
 * Whether to offer Event tools for a listing: one that already has them (on, or set up and switched off),
 * or a ticketed event whose dates fall on more than one day. A one-night show doesn't need passes and booths.
 * The page itself stays reachable either way.
 */
export function eventToolsApply(listing: Pick<Listing, "festival">, bookingMode: string | undefined, sessions: Pick<Session, "startsAt">[]) {
  if (listing.festival) return true;
  if (bookingMode !== "ticketed") return false;
  return new Set(sessions.map((s) => fromISO(s.startsAt).ymd)).size > 1;
}

/**
 * Tell staff devices their prices / options may be stale (see "Stale prices" in contracts/festival).
 * Call after ANY change to ticket prices, counter prices, menu items, booths, wallet settings or
 * staff permissions, in the same transaction as the change. Returns the new version.
 */
export const bumpOpsVersion = (listingId: string): Promise<number> => repo.listings.bumpOpsVersion(listingId);

/** The IST date (YYYY-MM-DD) a session is on: the date it starts. This is the `day` on ledger and redemption rows. */
export const sessionDay = (session: Pick<Session, "startsAt">): string => fromISO(session.startsAt).ymd;

/** The IST date an instant falls on. */
export const opsDay = (now: Date): string => istParts(now).ymd;

/**
 * The session "today" means at the venue: the one running right now if any (so a day that runs past
 * midnight stays that day until it ends), else the one whose IST date is today, else null (outside the event days).
 */
export function todaySession<S extends Pick<Session, "startsAt" | "endsAt">>(sessions: S[], now: Date): S | null {
  const t = now.getTime();
  const running = sessions.find((s) => new Date(s.startsAt).getTime() <= t && t < new Date(s.endsAt).getTime());
  if (running) return running;
  const today = istParts(now).ymd;
  return sessions.find((s) => sessionDay(s) === today) ?? null;
}

/**
 * Host bookings made without a phone number all belong to ONE shared account per host
 * (`walkin-<hostId>`, see host-ops `guestAccount`). That account is many strangers, so it is never
 * treated as a guest: its bookings are not aggregated ("guests, not bookings" applies per booking
 * for it), it holds no entry for the add-on rule, and its cards are found by booking, not by user.
 */
export const isSharedWalkIn = (user: Pick<User, "phone"> | null | undefined): boolean => !!user && user.phone.startsWith("walkin-");
