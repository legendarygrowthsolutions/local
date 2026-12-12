import "server-only";
import type { User } from "@/contracts";
import { newId } from "@/lib/crypto";
import { repo } from "@/repositories";
import type { OpsContext } from "./ops-context";

/**
 * The account behind a mobile number, created if this is the first time we see the number, so a card
 * or a counter sale always belongs to a real person who can later sign in with that number and find it.
 * The number is whatever staff typed: it is not verified by a code here.
 *
 * Call it BEFORE the request's transaction: an account existing is harmless, and a duplicate insert
 * (two counters, the same new number) must not abort the request on Postgres.
 */
export async function accountForPhone(ctx: OpsContext, phone: string, name: string | null | undefined): Promise<User> {
  const found = await repo.users.byPhone(phone);
  if (found) return found;
  const fresh: User = { id: newId("u"), phone, name: name?.trim() || "Guest", gender: null, dob: null, cityId: ctx.host.cityId, interests: [], role: "user", saved: [], following: [], createdAt: new Date().toISOString() };
  try {
    return await repo.users.insert(fresh);
  } catch (e) {
    const raced = await repo.users.byPhone(phone);
    if (raced) return raced;
    throw e;
  }
}
