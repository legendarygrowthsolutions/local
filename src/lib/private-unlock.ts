import "server-only";
import { cookies, headers } from "next/headers";
import { sessionCookieOptions } from "./session-cookie";

/** Cookie holding a guest's unlock proof for one password-protected private event (see services/private-access.ts). */
const name = (listingId: string) => `tonite_x_${listingId.replace(/[^A-Za-z0-9_-]/g, "")}`;
const DAYS = 30;

export async function readUnlock(listingId: string): Promise<string | null> {
  return (await cookies()).get(name(listingId))?.value ?? null;
}

/** Server actions and route handlers only. */
export async function storeUnlock(listingId: string, proof: string) {
  (await cookies()).set(name(listingId), proof, { ...sessionCookieOptions(), maxAge: DAYS * 24 * 60 * 60 });
}

/** The caller's address for rate limits, read the same way as lib/api/handler.ts clientIp. */
export async function actionIp(): Promise<string> {
  const h = await headers();
  const trusted = process.env.TRUSTED_IP_HEADER;
  if (trusted) return h.get(trusted)?.split(",")[0].trim() || "unknown";
  const xff = h.get("x-forwarded-for");
  return xff ? xff.split(",").pop()!.trim().slice(0, 64) : "unknown";
}
