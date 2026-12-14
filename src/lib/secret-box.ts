import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Seals small secrets (a host's gateway key secret) before they go in the database, with
 * AES-256-GCM. The key comes from GATEWAY_SECRETS_KEY, which is deliberately separate from
 * AUTH_SECRET so that rotating one never locks out the other. Losing or changing it makes every
 * stored secret unreadable: hosts would have to be connected again.
 *
 * Format: `v1.<iv>.<tag>.<ciphertext>`, each part base64url.
 */
function key() {
  const k = process.env.GATEWAY_SECRETS_KEY;
  if (k && k.length >= 32) return createHash("sha256").update(k).digest();
  if (process.env.NODE_ENV === "production") throw new Error("GATEWAY_SECRETS_KEY must be set (32+ characters) to store host gateway keys");
  return createHash("sha256").update("dev-only-insecure-gateway-secrets-key").digest();
}

/** Whether secrets can be sealed here. False only in production without GATEWAY_SECRETS_KEY. */
export function canSeal() {
  try {
    key();
    return true;
  } catch {
    return false;
  }
}

export function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Throws if the value was tampered with or sealed with a different key. */
export function open(sealed: string) {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || data === undefined) throw new Error("Unreadable sealed secret");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}
