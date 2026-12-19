/**
 * DECFY 2026 by Halff Time, sold on tonite. Run after the reference data and the event sync (which imports District's
 * copy of the event):
 *
 *   npm run events:decfy            (DATABASE_URL, default ./data/tonite.db)
 *
 * Creates, if missing: the organiser's account (OWNER_PHONE), the Halff Time host (approved) with that account as owner,
 * and the DECFY listing as a four-day ticketed event with a day ticket per day, event tools switched on (gate and box
 * office) so the staff portal works. Details are from the event's District page (23 to 26 Dec 2026, gates 12 PM to
 * 10 PM, ₹118 on days 1 and 2, ₹236 on days 3 and 4, at most 10 per order, house rules). Then it links District's
 * imported copy to this listing ("Sold on tonite"), so buyers are sent here and the sync never brings it back.
 * Idempotent: rows that exist are left as they are. Runs under `--conditions=react-server` (see package.json).
 */
import "../load-env";
import { closeDb } from "../../src/db/client";
import { repo } from "../../src/repositories";
import { DEFAULT_WALLET, STANDARD_TICKET, type Booth, type FestivalConfig, type Host, type Listing, type Session, type TicketType, type User } from "../../src/contracts";
import { markSoldHere } from "../../src/services/sold-here";
import { withTransaction } from "../../src/db/client";

const OWNER_PHONE = process.env.DECFY_OWNER_PHONE ?? "9309172402";
const HOST_ID = "h_halff_time";
const LISTING_ID = "l_decfy_2026";
const DISTRICT_URL = "https://www.district.in/events/halff-time-present-decfy-2026-dec23-2026-buy-tickets";
const IMG = "https://cdn.district.in/assets/events/publisher";
const DAYS = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
const PRICES = [118, 118, 236, 236];
const now = new Date().toISOString();

const description = [
  "Celebrate five years of Halff Time with DECFY 2026: four days of entertainment, adventure, music and food under one roof.",
  "Go-karting, the AXL RATE Speeding League Championship, paintball and PlayStation tournaments, with a DJ set right in the middle of the go-karting track. Four evenings of live DJ performances, and movies under the stars with screenings for children and families.",
  "Food stalls, barbecue, a craft beer festival, a wine festival and mocktail-making sessions. Whether you love adventure, music or movies, or just want a day out with friends and family, there is something for everyone.",
  "Book entry for the days you want: each ticket admits one person on its day. Show your ticket QR at the gate.",
].join("\n\n");

const thingsToKnow = [
  "Gates open at 12 PM; the event runs until 10 PM each day",
  "Entry allowed for all ages; tickets required for ages 5 and above",
  "ID (Aadhaar, PAN, driving licence or passport) is required for entry",
  "One ticket admits one person on its day; show the ticket QR at the gate",
  "Pets are welcome at the venue",
  "Indoor (without AC) and outdoor areas, with seating and standing room",
  "Photography and recording allowed",
  "Free parking available",
];

async function main() {
  // The organiser's account: the number signs in at /host/login.
  let owner = await repo.users.byPhone(OWNER_PHONE);
  if (!owner) {
    owner = await repo.users.insert({ id: `u_halff_time`, phone: OWNER_PHONE, name: "Halff Time", gender: null, dob: null, cityId: "c_nagpur", interests: [], role: "user", saved: [], createdAt: now } as User);
    console.log("created account", OWNER_PHONE);
  }

  if (!(await repo.hosts.byId(HOST_ID))) {
    const host: Host = {
      id: HOST_ID, userId: owner.id, type: "venue", slug: "halff-time", brandName: "Halff Time", cityId: "c_nagpur",
      bio: "Go-karting, paintball, games, food and events at Drugdhamna, Nagpur.", instagram: null,
      kycStatus: "verified", status: "approved", since: "2021", contactName: "Halff Time", contactPhone: OWNER_PHONE, email: null, website: null,
      gstin: null, expectedPerMonth: "", wantsPaid: true, documents: [], reviewNote: null, submittedAt: now, mode: "marketplace",
    };
    await repo.hosts.insert(host);
    await repo.members.insert({ id: "hm_halff_time_owner", hostId: HOST_ID, userId: owner.id, phone: OWNER_PHONE, name: owner.name, role: "owner", status: "active", invitedBy: null, createdAt: now, scope: null });
    console.log("created host Halff Time");
  }

  if (!(await repo.listings.byId(LISTING_ID))) {
    const festival: FestivalConfig = { enabled: true, wallet: { ...DEFAULT_WALLET, enabled: false }, entryMode: "qr", walletPage: { enabled: false, otp: true } };
    const listing: Listing = {
      id: LISTING_ID, hostId: HOST_ID, cityId: "c_nagpur", areaId: "a_nagpur_wadi", categoryId: "cat_events", subcategoryId: "cat_events_festivals",
      templateId: "tpl_ticket_multi", slug: "decfy-2026", title: "DECFY 2026",
      summary: "Halff Time turns five: four days of go-karting, paintball, DJs, movies under the stars and a food, beer and wine festival.",
      description,
      media: [`${IMG}/event_cover_image_vertical/01M9YZYZY1WF9ZM7X2AGWRQFF2.jpg`, `${IMG}/event_cover_image_horizontal/01M9YZYPBSX3M7EPSG7HCMTHQT.jpg`],
      venueName: "Halff Time Venue", address: "Khasra 54, Drugdhamna, Nagpur, Maharashtra 440021", lat: 21.1650023, lng: 78.9485219,
      ageLimit: "All ages", languages: ["Hindi", "English"], tags: ["festivals", "events", "paid", "go-karting", "dj"], thingsToKnow,
      externalUrl: null, status: "live", featuredRank: null, formFields: [], createdAt: now, reviewNote: null,
      visibility: "public", shareToken: null, inviteOnly: false,
    };
    const sessions: Session[] = DAYS.map((d, i) => ({ id: `s_decfy_${i + 1}`, listingId: LISTING_ID, startsAt: `${d}T12:00:00+05:30`, endsAt: `${d}T22:00:00+05:30`, capacity: 3000, sold: 0, label: `Day ${i + 1}` }));
    const tickets: TicketType[] = sessions.map((s, i) => ({
      ...STANDARD_TICKET, id: `t_decfy_day${i + 1}`, listingId: LISTING_ID, sessionId: s.id, name: `Day ${i + 1} entry`, description: "This ticket grants entry to one person on the day.",
      price: PRICES[i], qty: 3000, sold: 0, perOrderMax: 10, isPass: false, gstPct: 0, kind: "entry", itemKey: "entry", counterPrice: null, channel: "both", includes: null,
    }));
    const booth = (id: string, sort: number, name: string, type: Booth["type"]): Booth => ({ id, listingId: LISTING_ID, name, type, itemKey: null, allowCustomAmount: false, active: true, sort, gstRate: 0, gstInclusive: true, vendor: null, kotMode: "off", kotCopies: 1, receiptMode: "off", creditsPerTap: 1, buyWhenShort: false });
    await withTransaction(async () => {
      await repo.listings.insert(listing);
      await repo.listings.setFestival(LISTING_ID, festival);
      await repo.listings.replaceSessions(LISTING_ID, sessions);
      await repo.listings.replaceTicketTypes(LISTING_ID, tickets);
      await repo.festival.booths.insert(booth("bo_decfy_gate", 0, "Main Gate", "gate"));
      await repo.festival.booths.insert(booth("bo_decfy_desk", 1, "Box Office", "desk"));
    });
    console.log("created listing DECFY 2026 (/nagpur/e/decfy-2026)");
  }

  // District's copy (imported by the event sync): replaced by this listing.
  const all = await repo.listings.listAll();
  const copy = all.find((l) => l.id.startsWith("l_imp1_") && l.externalUrl === DISTRICT_URL);
  if (!copy) console.log("District's copy isn't imported (run the event sync first); nothing to replace");
  else if (copy.status === "draft") console.log("District's copy is already replaced");
  else {
    let sys = await repo.users.byId("u_system_import");
    // A system account: its "phone" isn't a mobile number, so nobody can sign in as it.
    if (!sys) sys = await repo.users.insert({ id: "u_system_import", phone: "system-import", name: "Import (system)", gender: null, dob: null, cityId: null, interests: [], role: "user", saved: [], createdAt: now } as User);
    await markSoldHere({ ...sys, role: "admin" }, copy.id, LISTING_ID);
    console.log(`replaced District's copy ${copy.id}: it redirects to DECFY 2026 and the sync skips it`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
