import "server-only";
import { db, withTransaction } from "@/db/client";
import { repo } from "@/repositories";
import type { Listing, Session, User } from "@/contracts";
import { externalBooking } from "@/lib/external-booking";
import { sameEvent, type MatchCand } from "@/lib/events/match";
import { formatDate, fromISO } from "@/lib/time";
import { badRequest, notFound } from "./errors";
import { isPublic } from "./visibility";

/**
 * Events imported from another platform (the event sync's `l_imp1_…` listings) that are now sold on tonite.
 * The organiser lists the event here with real tickets; a superadmin links the imported copy to that listing.
 * While linked, the imported copy is a draft (out of discovery, search and the sitemap), its old address redirects
 * to the organiser's listing, and the event sync skips the event on every platform it came from.
 */

const IMPORTED = "l_imp1_";
export const isImported = (id: string) => id.startsWith(IMPORTED);

/** How far apart (days) an imported event's first date may be from ours and still be offered as a copy of it. */
const WINDOW_DAYS = 3;

export interface ImportedCopy {
  id: string;
  title: string;
  /** "District", "BookMyShow"; the bare host for a site we don't name. */
  platform: string;
  url: string | null;
  whenLabel: string;
  /** Already linked to this listing. */
  linked: boolean;
  /** The sync's own duplicate rule thinks it's the same event (same time, place and title). */
  match: boolean;
}

const firstUpcoming = (sessions: Session[], now: number) => sessions.find((s) => new Date(s.endsAt).getTime() > now) ?? sessions[0] ?? null;
const cand = (l: Listing, start: string): MatchCand => ({
  src: l.id,
  title: l.title,
  venue: l.venueName ?? "",
  start,
  lat: l.lat ?? 0,
  lng: l.lng ?? 0,
  geo: l.lat != null && l.lng != null,
});
const platformOf = (url: string | null) => {
  const b = externalBooking(url, false);
  if (!b) return "another site";
  return b.platform ?? new URL(b.href).hostname.replace(/^www\./, "");
};

/** The imported copies an admin can link to `listingId` (an event that takes bookings here): linked ones first, then likely matches, then by date. */
export async function importedCopiesFor(listingId: string, now = new Date()): Promise<ImportedCopy[] | null> {
  const listing = await repo.listings.byId(listingId);
  if (!listing || isImported(listing.id)) return null;
  const tpl = await repo.templates.byId(listing.templateId);
  if (!tpl || tpl.bookingMode === "none") return null;
  const linkedIds = new Set((await db().selectFrom("listingSoldHere").select("importedId").where("listingId", "=", listingId).execute()).map((r) => r.importedId));
  const live = (await repo.listings.listLive(listing.cityId)).filter((l) => isImported(l.id));
  const linked = (await Promise.all([...linkedIds].map((id) => repo.listings.byId(id)))).filter((l): l is Listing => !!l);
  const pool = [...linked, ...live.filter((l) => !linkedIds.has(l.id))];
  const sessions = await repo.listings.sessions([listing.id, ...pool.map((l) => l.id)]);
  const of = (id: string) => sessions.filter((s) => s.listingId === id);
  const nowMs = now.getTime();
  const ours = firstUpcoming(of(listing.id), nowMs);
  const out: (ImportedCopy & { start: string })[] = [];
  for (const l of pool) {
    const first = firstUpcoming(of(l.id), nowMs);
    if (!first) continue;
    const isLinked = linkedIds.has(l.id);
    const apart = ours ? Math.abs(new Date(first.startsAt).getTime() - new Date(ours.startsAt).getTime()) / 86_400_000 : 0;
    if (!isLinked && (!ours || apart > WINDOW_DAYS)) continue;
    out.push({
      id: l.id,
      title: l.title,
      platform: platformOf(l.externalUrl),
      url: l.externalUrl,
      whenLabel: formatDate(fromISO(first.startsAt).ymd),
      linked: isLinked,
      match: !!ours && sameEvent(cand(l, first.startsAt), cand(listing, ours.startsAt)).same,
      start: first.startsAt,
    });
  }
  out.sort((a, b) => Number(b.linked) - Number(a.linked) || Number(b.match) - Number(a.match) || a.start.localeCompare(b.start));
  return out.map((c): ImportedCopy => ({ id: c.id, title: c.title, platform: c.platform, url: c.url, whenLabel: c.whenLabel, linked: c.linked, match: c.match }));
}

/** Link an imported copy to the organiser's listing that sells the event here. */
export async function markSoldHere(admin: User, importedId: string, listingId: string) {
  if (!isImported(importedId)) throw badRequest("Only an event imported from another platform can be replaced");
  const [imported, listing] = await Promise.all([repo.listings.byId(importedId), repo.listings.byId(listingId)]);
  if (!imported || !listing) throw notFound("Listing not found");
  if (isImported(listing.id)) throw badRequest("Pick the organiser's own listing, not another imported one");
  const tpl = await repo.templates.byId(listing.templateId);
  if (!tpl || tpl.bookingMode === "none") throw badRequest("That listing doesn't take bookings on tonite yet");
  if (imported.cityId !== listing.cityId) throw badRequest("The two listings are in different cities");
  const offers = await db().selectFrom("listingOffers").select("url").where("listingId", "=", importedId).execute();
  const urls = [...new Set([imported.externalUrl, ...offers.map((o) => o.url)].filter((u): u is string => !!u))];
  await withTransaction(async () => {
    await db().deleteFrom("listingSoldHere").where("importedId", "=", importedId).execute();
    await db()
      .insertInto("listingSoldHere")
      .values({ importedId, listingId, urls: JSON.stringify(urls), createdBy: admin.id, createdAt: new Date().toISOString() })
      .execute();
    await repo.listings.update(importedId, { status: "draft" });
  });
}

/** Undo: the imported copy goes back on discovery with its "Book on …" button, and the sync looks after it again. */
export async function unmarkSoldHere(importedId: string) {
  const row = await db().selectFrom("listingSoldHere").select("importedId").where("importedId", "=", importedId).executeTakeFirst();
  if (!row) throw notFound("That event isn't linked");
  await withTransaction(async () => {
    await db().deleteFrom("listingSoldHere").where("importedId", "=", importedId).execute();
    await repo.listings.update(importedId, { status: "live" });
  });
}

/** Where an imported copy's old address should go now: the organiser's listing, while it is public. Null otherwise. */
export async function soldHereRedirect(importedId: string): Promise<string | null> {
  const row = await db().selectFrom("listingSoldHere").select("listingId").where("importedId", "=", importedId).executeTakeFirst();
  if (!row) return null;
  const target = await repo.listings.byId(row.listingId);
  if (!target || !(await isPublic(target))) return null;
  const city = await repo.cities.byId(target.cityId);
  return city ? `/${city.slug}/e/${target.slug}` : null;
}

/** `soldHereRedirect` from an event page address (city slug and listing slug). */
export async function soldHereRedirectFor(citySlug: string, slug: string): Promise<string | null> {
  const city = await repo.cities.bySlug(citySlug);
  const listing = city ? await repo.listings.bySlug(city.id, slug) : null;
  return listing && isImported(listing.id) ? soldHereRedirect(listing.id) : null;
}
