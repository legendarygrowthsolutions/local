import "server-only";
import type { ClubJoinInput, ClubStatus, User } from "@/contracts";
import { repo } from "@/repositories";
import { CLUB_CONSENT } from "@/lib/club";
import { notFound } from "./errors";
import { DEFAULT_NOTIFICATIONS } from "./users";

/**
 * tonite membership: free and site-wide. Joining is the person's consent to member messages, so it
 * also switches on "Offers and picks" (the promo channel broadcasts use); leaving switches it off.
 */

export async function clubStatus(userId: string): Promise<ClubStatus> {
  const row = await repo.club.get(userId);
  return row && !row.leftAt ? { member: true, joinedAt: row.joinedAt } : { member: false, joinedAt: null };
}

export async function joinClub(user: User, input: ClubJoinInput, now = new Date()): Promise<ClubStatus> {
  if (input.bookingId) {
    const b = await repo.bookings.byId(input.bookingId);
    if (!b || b.userId !== user.id) throw notFound("Booking not found");
  }
  const current = await clubStatus(user.id);
  if (current.member) return current;
  const joinedAt = now.toISOString();
  await repo.club.upsert({
    userId: user.id,
    cityId: user.cityId ?? null,
    source: input.source,
    bookingId: input.bookingId,
    consentText: CLUB_CONSENT,
    joinedAt,
    leftAt: null,
  });
  await setOffers(user, true);
  return { member: true, joinedAt };
}

export async function leaveClub(user: User, now = new Date()): Promise<ClubStatus> {
  await repo.club.leave(user.id, now.toISOString());
  await setOffers(user, false);
  return { member: false, joinedAt: null };
}

async function setOffers(user: User, offers: boolean) {
  const prefs = user.notifications ?? DEFAULT_NOTIFICATIONS;
  if (prefs.offers !== offers) await repo.users.update(user.id, { notifications: { ...prefs, offers } });
}
