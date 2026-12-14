import "server-only";
import {
  CASH_PURSE, entryOnCard, parsePurse,
  type Entitlement, type EntryMode, type LedgerEntry, type Listing, type PublicWalletInfo, type PublicWalletView, type Session, type TicketType, type User,
} from "@/contracts";
import { phoneKey, tagLabel } from "@/lib/discounts/engine";
import { repo } from "@/repositories";
import { forbidden, notFound, unauthorized } from "../errors";
import { rateLimit } from "../rate-limit";
import { isPublic } from "../visibility";
import { entryItemKeys, festivalOf, isSharedWalkIn, todaySession } from "./config";
import { ensureEntitlements, guestBookings } from "./entitlements";

/**
 * The event's public "check my balance" page (`/<city>/e/<slug>/wallet`, see `WalletPageConfigSchema`).
 *
 * A guest types their mobile number and sees what they hold at this event: money and credits on their
 * tap cards, what they bought but haven't collected at the Box Office yet, and their member tags.
 * - Login code off (`walletPage.otp` false): anyone can look a number up, so the answer carries balances
 *   only (no name, no transactions) and lookups are rate limited hard, per client and per number.
 * - Login code on: only the signed-in guest's own number, through the site's normal sign-in.
 * A signed-in guest looking up their own number always gets the full view, with their transactions.
 * A number with nothing at the event answers the same empty shape as any other, never "not found".
 */

/** Lookups by number without a login code: per client address and per number. */
export const WALLET_LOOKUP_LIMITS = { ip: { max: 20, windowMs: 60 * 60_000 }, phone: { max: 10, windowMs: 60 * 60_000 }, own: { max: 60, windowMs: 10 * 60_000 } } as const;

const RECENT = 20;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** What the page is (no personal data). */
export function publicWalletInfo(listing: Pick<Listing, "id" | "title" | "venueName" | "festival">): PublicWalletInfo {
  const f = festivalOf(listing);
  return { listingId: listing.id, title: listing.title, venueName: listing.venueName ?? "", enabled: !!f?.walletPage.enabled, otp: f?.walletPage.otp ?? true, walletEnabled: !!f?.wallet.enabled };
}

/** The page's address, or null when the listing has none (not a public festival). */
export async function walletPageHref(listing: Pick<Listing, "cityId" | "slug" | "festival">): Promise<string | null> {
  if (!festivalOf(listing)?.walletPage.enabled) return null;
  const city = await repo.cities.byId(listing.cityId);
  return city ? `/${city.slug}/e/${listing.slug}/wallet` : null;
}

/** A public festival listing, or 404. The wallet page must also be switched on unless `anyPage`. */
async function publicFestival(listing: Listing | null, anyPage = false): Promise<Listing> {
  const f = listing ? festivalOf(listing) : null;
  if (!listing || !f || !(await isPublic(listing)) || (!anyPage && !f.walletPage.enabled)) throw notFound("Page not found");
  return listing;
}

/** The listing behind `/<city>/e/<slug>/wallet`; 404 unless it is a public festival with the wallet page on. */
export async function walletPageListing(citySlug: string, slug: string): Promise<Listing> {
  const city = await repo.cities.bySlug(citySlug);
  return publicFestival(city ? await repo.listings.bySlug(city.id, slug) : null);
}

/**
 * What a festival booking's ticket needs to say about getting in: how entry works and where the wallet
 * page is. 404 for anything but a public festival listing.
 */
export async function festivalGuestInfo(listingId: string): Promise<PublicWalletInfo & { entryMode: EntryMode; href: string | null }> {
  const listing = await publicFestival(await repo.listings.byId(listingId), true);
  return { ...publicWalletInfo(listing), entryMode: festivalOf(listing)!.entryMode, href: await walletPageHref(listing) };
}

/**
 * The API's lookup: applies the page's rules (login code on / off, own number, rate limits) and returns the view.
 * `me` is the signed-in user, if any; `ip` the client address for the rate limit.
 */
export async function lookupPublicWallet(listingId: string, phone: string, opts: { me: Pick<User, "id" | "phone"> | null; ip: string; now?: Date }): Promise<PublicWalletView> {
  const now = opts.now ?? new Date();
  const listing = await publicFestival(await repo.listings.byId(listingId));
  const otp = festivalOf(listing)!.walletPage.otp;
  const own = !!opts.me && phoneKey(opts.me.phone) === phoneKey(phone);
  if (own) {
    await rateLimit(`wallet-page:user:${opts.me!.id}`, WALLET_LOOKUP_LIMITS.own.max, WALLET_LOOKUP_LIMITS.own.windowMs, "You're refreshing a lot. Please wait a minute.", now);
    return publicWallet(listing.id, phone, { verified: true, now });
  }
  if (otp) {
    if (!opts.me) throw unauthorized();
    throw forbidden("Sign in with that number to see its balance");
  }
  const msg = "Too many lookups. Please wait a while and try again.";
  await rateLimit(`wallet-page:ip:${opts.ip}`, WALLET_LOOKUP_LIMITS.ip.max, WALLET_LOOKUP_LIMITS.ip.windowMs, msg, now);
  await rateLimit(`wallet-page:phone:${phoneKey(phone) ?? phone}`, WALLET_LOOKUP_LIMITS.phone.max, WALLET_LOOKUP_LIMITS.phone.windowMs, msg, now);
  return publicWallet(listing.id, phone, { verified: false, now });
}

/** Readable names for item purses: the event's entry and add-on tickets, then pass credits. */
function itemLabels(tickets: TicketType[]) {
  const labels = new Map<string, string>();
  for (const t of tickets) {
    if (t.kind === "entry" && !labels.has(t.itemKey ?? "entry")) labels.set(t.itemKey ?? "entry", t.name);
    if (t.kind === "addon" && t.itemKey && !labels.has(t.itemKey)) labels.set(t.itemKey, t.name);
    for (const c of t.includes?.credits ?? []) if (!labels.has(c.itemKey)) labels.set(c.itemKey, c.label);
  }
  return labels;
}

/**
 * What one phone number holds at an event. Never touches the shared walk-in account. Without `verified`
 * there is no name and no transactions. Read-only, apart from creating a confirmed booking's entitlement
 * rows on first read (as every reader of them does).
 */
export async function publicWallet(listingId: string, phone: string, opts: { verified: boolean; now?: Date }): Promise<PublicWalletView> {
  const now = opts.now ?? new Date();
  const verified = opts.verified;
  const listing = await repo.listings.byId(listingId);
  const fest = listing ? festivalOf(listing) : null;
  if (!listing || !fest) throw notFound("Page not found");
  const view: PublicWalletView = { verified, name: null, memberTags: [], cards: [], toCollect: [], recent: [] };
  const key = phoneKey(phone);
  if (!key) return view;

  const tagsOf = async () => (await repo.discounts.tags.forPhone(key, listing.hostId)).host.map(tagLabel).sort();
  const [sessions, tickets, found] = await Promise.all([repo.listings.sessions([listingId]), repo.listings.ticketTypes([listingId]), repo.users.byPhone(key)]);
  const guest = found && !isSharedWalkIn(found) ? found : null;
  // Tags sit on the number, so a number without an account can still carry one.
  if (!guest) return { ...view, memberTags: await tagsOf() };

  const bookings = await guestBookings(listingId, guest.id);
  const ents: Entitlement[] = [];
  for (const b of bookings) ents.push(...(await ensureEntitlements(b.id)));
  // Read after the entitlements: the first read of a confirmed pass booking is what gives its member tags.
  view.memberTags = await tagsOf();

  // Their cards at this event: by account, and any issued against one of their bookings.
  const theirs = [...(await repo.festival.cards.byUser(guest.id, listingId)), ...(bookings.length ? await repo.festival.cards.byBookings(bookings.map((b) => b.id)) : [])].filter((c) => c.listingId === listingId);
  const cards = [...new Map(theirs.map((c) => [c.id, c])).values()].sort((a, b) => cmp(a.issuedAt, b.issuedAt) || cmp(a.id, b.id));
  // A replaced card's balances moved to its replacement: only its history is worth showing.
  const shown = cards.filter((c) => c.status !== "replaced");
  const balances = await repo.festival.balances.listByCards(shown.map((c) => c.id));

  const today = todaySession(sessions, now);
  const byId = new Map<string, Session>(sessions.map((s) => [s.id, s]));
  const labels = itemLabels(tickets);
  const entryKeys = entryItemKeys(tickets);
  const start = (sessionId: string | null) => (sessionId ? byId.get(sessionId)?.startsAt ?? "" : "~");
  const dayLabel = (sessionId: string | null) => (sessionId ? byId.get(sessionId)?.label ?? null : null);

  view.cards = shown.map((c) => ({
    last4: c.uid.slice(-4),
    status: c.status,
    cash: balances.find((b) => b.cardId === c.id && b.purse === CASH_PURSE)?.balance ?? 0,
    credits: balances
      .filter((b) => b.cardId === c.id && b.purse !== CASH_PURSE && b.balance > 0)
      .map((b) => ({ b, p: parsePurse(b.purse) as { cash: false; itemKey: string; sessionId: string | null } }))
      .sort((x, y) => cmp(start(x.p.sessionId), start(y.p.sessionId)) || cmp(x.b.purse, y.b.purse))
      .map(({ b, p }) => ({
        label: labels.get(p.itemKey) ?? p.itemKey,
        dayLabel: dayLabel(p.sessionId),
        balance: b.balance,
        validToday: p.sessionId ? p.sessionId === today?.id : today !== null,
        entry: entryKeys.includes(p.itemKey) && !!p.sessionId,
      })),
  }));

  // Bought, not on a card yet. Entry only when the event keeps entry on the card; nothing for a day that is over.
  const onCard = entryOnCard(fest.entryMode);
  const collect = new Map<string, PublicWalletView["toCollect"][number] & { order: string }>();
  for (const e of ents) {
    const left = Math.max(0, e.qty - e.used);
    if (left <= 0 || (e.kind === "entry" && !onCard)) continue;
    const s = e.sessionId ? byId.get(e.sessionId) : null;
    if (e.sessionId && (!s || new Date(s.endsAt).getTime() <= now.getTime())) continue;
    const k = `${e.kind}|${e.sessionId ?? ""}|${e.label}`;
    const row = collect.get(k);
    if (row) row.qty += left;
    else collect.set(k, { label: e.label, dayLabel: dayLabel(e.sessionId), qty: left, entry: e.kind === "entry", order: `${start(e.sessionId)}|${e.kind === "entry" ? 0 : 1}|${e.label}` });
  }
  view.toCollect = [...collect.values()].sort((a, b) => cmp(a.order, b.order)).map((r) => ({ label: r.label, dayLabel: r.dayLabel, qty: r.qty, entry: r.entry }));

  if (!verified) return view;
  view.name = guest.name ?? cards.find((c) => c.holderName)?.holderName ?? null;
  const booths = await repo.festival.booths.listByListing(listingId);
  const rows: LedgerEntry[] = [];
  for (const c of cards) rows.push(...(await repo.festival.ledger.listByCard(c.id, RECENT)));
  view.recent = rows
    .filter((r) => r.type !== "card_fee")
    .sort((a, b) => cmp(b.createdAt, a.createdAt) || cmp(b.id, a.id))
    .slice(0, RECENT)
    .map((r) => {
      const boothName = r.boothId ? booths.find((b) => b.id === r.boothId)?.name ?? null : null;
      return { at: r.createdAt, type: r.type, label: rowLabel(r, boothName, labels, dayLabel), amount: r.amount, money: r.purse === CASH_PURSE, boothName };
    });
  return view;
}

/** A ledger row in the guest's words: "Pav Bhaji, 2 × Cold Coffee", "Money added", "Movie Night · Day 1 used". */
function rowLabel(r: LedgerEntry, boothName: string | null, labels: Map<string, string>, dayLabel: (sessionId: string | null) => string | null): string {
  const items = r.items?.length ? r.items.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.name}`).join(", ") : null;
  const p = parsePurse(r.purse);
  const credit = p.cash ? null : [labels.get(p.itemKey) ?? p.itemKey, dayLabel(p.sessionId)].filter(Boolean).join(" · ");
  switch (r.type) {
    case "topup":
      return "Money added";
    case "comp_topup":
      return "Money added (complimentary)";
    case "charge":
      return items ?? (boothName ? `Paid at ${boothName}` : "Payment");
    case "credit_load":
      return `${credit ?? items ?? "Credit"} added`;
    case "credit_use":
      return `${credit ?? items ?? "Credit"} used`;
    case "refund":
      return items ? `Refund: ${items}` : "Refund";
    case "transfer_in":
      return "Moved from your old card";
    case "transfer_out":
      return "Moved to your new card";
    case "adjust":
      return "Adjustment";
    default:
      return items ?? "Card";
  }
}

