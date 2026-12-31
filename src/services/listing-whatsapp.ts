import "server-only";
import type { User } from "@/contracts";
import { db } from "@/db/client";
import { repo } from "@/repositories";
import { notFound } from "./errors";

/** Per-event switch for booking confirmations on WhatsApp (lib/providers/whatsapp-booking.ts). Superadmins only: tonite pays per message. */
export async function whatsappConfirmationsOn(listingId: string): Promise<boolean> {
  return !!(await db().selectFrom("listingWhatsapp").select("listingId").where("listingId", "=", listingId).executeTakeFirst());
}

export async function setWhatsappConfirmations(admin: User, listingId: string, on: boolean) {
  if (!(await repo.listings.byId(listingId))) throw notFound("Listing not found");
  if (!on) await db().deleteFrom("listingWhatsapp").where("listingId", "=", listingId).execute();
  else if (!(await whatsappConfirmationsOn(listingId))) await db().insertInto("listingWhatsapp").values({ listingId, createdBy: admin.id, createdAt: new Date().toISOString() }).execute();
  console.info("[whatsapp] booking confirmations", on ? "on" : "off", { listingId, by: admin.id });
}
