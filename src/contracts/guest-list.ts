import { z } from "zod";
import { DISCOUNT_FLAT_MAX, DISCOUNT_KINDS, TAG_MAX } from "@/lib/discounts/engine";
import { ItemKeySchema } from "./festival";

/**
 * Guest lists for a multi-day event: "VIP", "Press", "Sponsors". An organiser keeps as many as they like, each with its
 * own perks, and adds people to them by mobile number.
 *
 * What a list gives everyone on it:
 * - `entryDays`: free entry on those days (each person gets one entry per day).
 * - `credits`: free add-ons, by item and day ("1 × Movie Night on Day 2").
 * - `ticketDiscount`: money off tickets they buy for this event, online or at the counter.
 * - `stallDiscount`: money off at this event's food stalls (card payments and the billing counter).
 *
 * How it works underneath, so nothing new is needed at the gate, the stalls or checkout:
 * - Entry and add-ons go on one complimentary booking per person (the gate and stalls see it like any other booking).
 * - The discounts are ordinary discount rules for the list's member tag, which everyone on the list carries.
 * Changing the free entry or add-ons applies to people added after the change; the discounts apply to everyone at once.
 */

const DiscountSchema = z
  .object({
    kind: z.enum(DISCOUNT_KINDS),
    value: z.number().positive("Enter how much to take off").multipleOf(0.01),
    /** Percent discounts: the most taken off one bill, in rupees. */
    maxDiscount: z.number().positive().max(DISCOUNT_FLAT_MAX).multipleOf(0.01).nullable().default(null),
  })
  .refine((d) => d.kind !== "pct" || d.value <= 100, { message: "A percentage can't be more than 100", path: ["value"] })
  .refine((d) => d.kind !== "flat" || d.value <= DISCOUNT_FLAT_MAX, { message: "That's too much off", path: ["value"] });
export type GuestListDiscount = z.infer<typeof DiscountSchema>;

export const GuestListPerksSchema = z.object({
  entryDays: z.array(z.string().max(60)).max(31).default([]),
  credits: z.array(z.object({ itemKey: ItemKeySchema, sessionId: z.string().max(60), qty: z.number().int().min(1).max(20) })).max(60).default([]),
  ticketDiscount: DiscountSchema.nullable().default(null),
  stallDiscount: DiscountSchema.nullable().default(null),
});
export type GuestListPerks = z.infer<typeof GuestListPerksSchema>;
export const NO_PERKS: GuestListPerks = { entryDays: [], credits: [], ticketDiscount: null, stallDiscount: null };

export const GuestListInputSchema = z.object({
  name: z.string().trim().min(2, "Name the list, like “VIP”").max(TAG_MAX),
  active: z.boolean().default(true),
  perks: GuestListPerksSchema,
});
export type GuestListInput = z.infer<typeof GuestListInputSchema>;

/**
 * Add people: one per line, "mobile number" or "mobile number, name" ("98765 43210, Asha Rao"). A line with only a name
 * is refused: every person on a list needs a number.
 */
export const GuestListAddSchema = z.object({ people: z.string().trim().min(10, "Enter at least one mobile number").max(40_000) });

/** One line of what was pasted, read. */
export interface GuestListLine { phone: string; name: string | null }
/** Read pasted lines: a 10-digit mobile number anywhere on the line, the rest (if any) as the name. */
export function readGuestLines(text: string): { people: GuestListLine[]; bad: string[] } {
  const seen = new Map<string, GuestListLine>();
  const bad: string[] = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/(?:\+?91[\s-]*)?([6-9](?:[\s-]*\d){9})(?!\d)/);
    if (!m) {
      bad.push(line.slice(0, 40));
      continue;
    }
    const phone = m[1].replace(/\D/g, "");
    const name = (line.slice(0, m.index) + " " + line.slice(m.index! + m[0].length)).replace(/[,;|\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || null;
    seen.set(phone, { phone, name: name ?? seen.get(phone)?.name ?? null });
  }
  return { people: [...seen.values()], bad };
}

export interface GuestListMemberView {
  id: string;
  phone: string;
  name: string | null;
  /** The complimentary booking with their entry and add-ons, when the list gives any. */
  bookingCode: string | null;
  /** Of what that booking gives, how much is used (entry admitted, add-ons taken). */
  used: number;
  total: number;
  addedAt: string;
}

export interface GuestListView {
  id: string;
  name: string;
  /** The member tag everyone on it carries, as shown ("VIP"). */
  tagLabel: string;
  active: boolean;
  perks: GuestListPerks;
  members: GuestListMemberView[];
}

/** Everything the Guest lists tab shows for one event. */
export interface GuestListsSetup {
  lists: GuestListView[];
  /** What a list can give: the event's days and add-ons (by item and day). */
  days: { id: string; label: string }[];
  addons: { itemKey: string; name: string; days: { sessionId: string; label: string }[] }[];
  /** The food stalls exist, so a stall discount means something. */
  hasStalls: boolean;
}

/** What adding people did. */
export interface GuestListAddResult {
  setup: GuestListsSetup;
  added: number;
  /** Already on the list. */
  already: number;
  /** Lines that had no mobile number. */
  bad: string[];
}
