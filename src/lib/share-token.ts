
import { randomBytes } from "node:crypto";

/** A URL-safe, unguessable share token: 16 random bytes, base64url, 22 chars. */
export function newShareToken(): string {
  return randomBytes(16).toString("base64url");
}
