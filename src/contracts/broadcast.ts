import { z } from "zod";

/**
 * Admin broadcasts: a message sent to the in-app inbox of everyone in an audience.
 * `kind`: "update" (news about something they booked or follow) reaches everyone in the audience;
 * "promo" (offers, picks) only reaches people who switched "Offers and picks" on.
 */

const id = z.string().min(1).max(80);
const city = z.string().max(80).nullable().default(null);

export const BroadcastAudienceSchema = z.discriminatedUnion("type", [
  /** Everyone with an account (optionally only those whose city is this one). */
  z.object({ type: z.literal("all"), cityId: city }),
  /** Anyone with a booking in the last `sinceDays` days (or ever), optionally in one city. */
  z.object({ type: z.literal("booked_any"), cityId: city, sinceDays: z.number().int().min(1).max(3650).nullable().default(null) }),
  /** Booked this event / listing. `upcomingOnly`: their booking hasn't started yet. */
  z.object({ type: z.literal("booked_listing"), listingId: id, upcomingOnly: z.boolean().default(false) }),
  /** Booked at this venue. */
  z.object({ type: z.literal("booked_venue"), venueId: id, upcomingOnly: z.boolean().default(false) }),
  /** Booked anything from this host (its listings and venues). */
  z.object({ type: z.literal("booked_host"), hostId: id, upcomingOnly: z.boolean().default(false) }),
  /** Follow this host / brand. */
  z.object({ type: z.literal("followers"), hostId: id }),
  /** Saved this listing or venue. */
  z.object({ type: z.literal("saved"), itemId: id }),
  /** Picked this category as an interest (optionally in one city). */
  z.object({ type: z.literal("interest"), category: z.string().min(1).max(80), cityId: city }),
  /** Owners and active team members of approved hosts. */
  z.object({ type: z.literal("hosts"), cityId: city }),
]);
export type BroadcastAudience = z.infer<typeof BroadcastAudienceSchema>;
export type BroadcastAudienceType = BroadcastAudience["type"];

/** A link inside the site ("/nagpur/e/…"), never another domain. */
const internalHref = z
  .string()
  .trim()
  .max(300)
  .refine((s) => s === "" || (/^\/(?!\/)/.test(s) && !/\s/.test(s)), "Use a link on this site, starting with /")
  .transform((s) => s || null);

export const BroadcastInputSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(80, "Keep the title under 80 characters"),
  body: z.string().trim().max(500, "Keep the message under 500 characters").default(""),
  href: internalHref.default(""),
  kind: z.enum(["update", "promo"]),
  audience: BroadcastAudienceSchema,
});
export type BroadcastInput = z.infer<typeof BroadcastInputSchema>;
