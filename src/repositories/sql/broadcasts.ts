import "server-only";
import type { BroadcastAudience } from "@/contracts";
import { db } from "@/db/client";
import { istParts, toISO } from "@/lib/time";
import type { BroadcastsTable } from "@/db/tables";
import type { AudienceMember, BroadcastRecord, BroadcastsRepository, BroadcastTarget } from "../types";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Bookings that count as "booked": not holds, failures or cancellations, and not seeded demo volume. */
const BOOKED = ["requested", "confirmed", "checked_in"] as const;

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

function fromRow(r: BroadcastsTable): BroadcastRecord {
  let audience = { type: "all", cityId: null } as BroadcastAudience;
  try {
    audience = JSON.parse(r.audience);
  } catch {}
  return { ...r, kind: r.kind as BroadcastRecord["kind"], audience, recipients: Number(r.recipients) };
}

/** A subquery of user ids for the audience. */
function audienceIds(a: BroadcastAudience, now: string) {
  const booked = () => db().selectFrom("bookings").select("userId").where("status", "in", [...BOOKED]).where("seeded", "=", 0);
  switch (a.type) {
    case "all": {
      let q = db().selectFrom("users").select("id as userId");
      if (a.cityId) q = q.where("cityId", "=", a.cityId);
      return q;
    }
    case "booked_any": {
      let q = booked();
      if (a.cityId) q = q.where("cityId", "=", a.cityId);
      if (a.sinceDays) q = q.where("createdAt", ">=", new Date(Date.parse(now) - a.sinceDays * 86_400_000).toISOString());
      return q;
    }
    case "booked_listing":
    case "booked_venue":
    case "booked_host": {
      let q = booked();
      if (a.type === "booked_listing") q = q.where("listingId", "=", a.listingId);
      else if (a.type === "booked_venue") q = q.where("venueId", "=", a.venueId);
      else
        q = q.where((eb) =>
          eb.or([
            eb("listingId", "in", db().selectFrom("listings").select("id").where("hostId", "=", a.hostId)),
            eb("venueId", "in", db().selectFrom("venues").select("id").where("hostId", "=", a.hostId)),
          ]),
        );
      // Booking times are stored as IST with a fixed "+05:30" offset, so compare in that form.
      if (a.upcomingOnly) {
        const p = istParts(new Date(now));
        q = q.where("startsAt", ">", toISO(p.ymd, p.mins));
      }
      return q;
    }
    case "followers":
      return db().selectFrom("userFollowing").select("userId").where("hostId", "=", a.hostId);
    case "saved":
      return db().selectFrom("userSaved").select("userId").where("itemId", "=", a.itemId);
    case "interest": {
      // `interests` is a JSON array of category slugs.
      let q = db().selectFrom("users").select("id as userId").where("interests", "like", like(JSON.stringify(a.category)));
      if (a.cityId) q = q.where("cityId", "=", a.cityId);
      return q;
    }
    case "hosts": {
      let hosts = db().selectFrom("hosts").select("id").where("status", "=", "approved");
      if (a.cityId) hosts = hosts.where("cityId", "=", a.cityId);
      return db().selectFrom("hostMembers").select("userId").where("status", "=", "active").where("userId", "is not", null).where("hostId", "in", hosts);
    }
  }
}

export const broadcastsRepository: BroadcastsRepository = {
  insert: async (b) => {
    await db()
      .insertInto("broadcasts")
      .values({ ...b, audience: JSON.stringify(b.audience) })
      .execute();
  },
  list: async (limit = 50) => (await db().selectFrom("broadcasts").selectAll().orderBy("createdAt", "desc").orderBy("id", "desc").limit(limit).execute()).map(fromRow),
  audience: async (a, now) => {
    const rows = await db()
      .selectFrom("users")
      .select(["id", "phone", "notifications"])
      .where("id", "in", audienceIds(a, now) as any)
      .execute();
    return rows.map((r): AudienceMember => {
      let offers = false;
      try {
        const n = typeof r.notifications === "string" ? JSON.parse(r.notifications) : r.notifications;
        offers = !!(n as { offers?: boolean } | null)?.offers;
      } catch {}
      return { id: r.id, phone: r.phone, offers };
    });
  },
  searchTargets: async (type, q) => {
    const term = like(q.trim());
    if (type === "listing") {
      const rows = await db()
        .selectFrom("listings as l")
        .leftJoin("cities as c", "c.id", "l.cityId")
        .select(["l.id", "l.title", "l.status", "c.name as city"])
        .where("l.title", "like", term)
        .orderBy("l.createdAt", "desc")
        .limit(15)
        .execute();
      return rows.map((r): BroadcastTarget => ({ id: r.id, label: r.title, sub: [r.city, r.status].filter(Boolean).join(" · ") }));
    }
    if (type === "venue") {
      const rows = await db()
        .selectFrom("venues as v")
        .leftJoin("cities as c", "c.id", "v.cityId")
        .select(["v.id", "v.name", "c.name as city"])
        .where("v.name", "like", term)
        .orderBy("v.name")
        .limit(15)
        .execute();
      return rows.map((r): BroadcastTarget => ({ id: r.id, label: r.name, sub: r.city ?? "" }));
    }
    const rows = await db()
      .selectFrom("hosts as h")
      .leftJoin("cities as c", "c.id", "h.cityId")
      .select(["h.id", "h.brandName", "h.status", "c.name as city"])
      .where("h.brandName", "like", term)
      .orderBy("h.brandName")
      .limit(15)
      .execute();
    return rows.map((r): BroadcastTarget => ({ id: r.id, label: r.brandName, sub: [r.city, r.status].filter(Boolean).join(" · ") }));
  },
};
