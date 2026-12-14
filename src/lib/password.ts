import "server-only";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** Salted scrypt hash for a short shared password (a private event's). Format: `s1.<salt>.<hash>`, base64url. */
export function hashPassword(plain: string): string {
  const salt = randomBytes(16);
  return ["s1", salt.toString("base64url"), scryptSync(plain, salt, 32).toString("base64url")].join(".");
}

export function verifyPassword(plain: string, stored: string): boolean {
  const [v, salt, hash] = stored.split(".");
  if (v !== "s1" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  const got = scryptSync(plain, Buffer.from(salt, "base64url"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}
