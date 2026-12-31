import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { repo } from "@/repositories";
import { ServiceError } from "./errors";
import { whatsappOtpFailed } from "./auth";

/**
 * Meta → us: WhatsApp Cloud API webhooks for our number. We only act on message statuses: a
 * `failed` status for a login code falls back to SMS (see whatsappOtpFailed), and one for a booking confirmation is
 * recorded on its row in `notifications`. Everything else
 * (sent / delivered / read, incoming messages) is acknowledged and ignored.
 *
 * Env: META_WA_APP_SECRET (signs every POST, X-Hub-Signature-256) and META_WA_VERIFY_TOKEN (a value
 * you choose and paste into the Meta app's webhook settings; echoed back during subscription).
 */

/** GET handshake when the webhook URL is saved in the Meta app. Returns the challenge to echo. */
export function verifyWhatsAppSubscription(params: URLSearchParams): string {
  const token = process.env.META_WA_VERIFY_TOKEN;
  if (!token) throw new ServiceError(503, "not_configured", "WhatsApp webhook is not configured");
  const given = params.get("hub.verify_token") ?? "";
  if (params.get("hub.mode") !== "subscribe" || !same(given, token)) throw new ServiceError(403, "bad_token", "Verify token mismatch");
  return params.get("hub.challenge") ?? "";
}

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

interface StatusEvent {
  id?: string;
  status?: string;
  errors?: { code?: number; title?: string; message?: string }[];
}
interface Payload {
  object?: string;
  entry?: { changes?: { field?: string; value?: { statuses?: StatusEvent[] } }[] }[];
}

/** Verify the signature over the raw body, then handle failed statuses. */
export async function handleWhatsAppWebhook(raw: string, signature: string | null, now = new Date()) {
  const secret = process.env.META_WA_APP_SECRET;
  if (!secret) throw new ServiceError(503, "not_configured", "WhatsApp webhook is not configured");
  const expected = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  if (!signature || !same(signature, expected)) throw new ServiceError(401, "bad_signature", "Invalid signature");

  let body: Payload;
  try {
    body = JSON.parse(raw) as Payload;
  } catch {
    throw new ServiceError(400, "bad_json", "Body is not JSON");
  }
  const results: Record<string, string> = {};
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const st of change.value?.statuses ?? []) {
        if (st.status !== "failed" || !st.id) continue;
        const err = st.errors?.[0];
        const reason = `${err?.code ?? "?"} ${err?.title ?? err?.message ?? "failed"}`;
        results[st.id] = (await repo.notifications.failByRef("meta", st.id, reason.slice(0, 300))) ? "booking_failed" : await whatsappOtpFailed(st.id, reason, now);
      }
    }
  }
  return { ok: true, handled: results };
}
