import "server-only";
import type { User } from "@/contracts";
import { repo } from "@/repositories";
import { config } from "@/lib/config";
import { deliverLoginCode, deliverOtp, otpChannels, smsProvider, whatsappOtpTtlMin, type OtpChannel } from "@/lib/providers/sms";
import { hmac, newId, randomDigits, safeEqual } from "@/lib/crypto";
import { badRequest, ServiceError } from "./errors";
import { activateInvites } from "./host";
import { rateLimit } from "./rate-limit";

const OTP_TTL_MS = 5 * 60_000;
const RESEND_SEC = 30;
const MAX_ATTEMPTS = 5;

const hashCode = (phone: string, code: string) => hmac(config.authSecret(), `${phone}:${code}`);

/** Meta's template states its own expiry; every other carrier says 5 minutes. */
const ttlMs = (via: string) => (via === "meta" ? whatsappOtpTtlMin() * 60_000 : OTP_TTL_MS);

/**
 * Send a one-time code. Codes are random, stored only as an HMAC, expire in 5 minutes (WhatsApp: as
 * long as the Meta template says, 10 by default) and allow 5 guesses. Sends are limited per number
 * (resend cooldown, 5 per hour) and per client IP.
 *
 * Channel: WhatsApp first when Meta is configured, unless the person asked for SMS. If WhatsApp
 * refuses at send time the code goes by SMS instead; if it fails later, see `whatsappOtpFailed`.
 */
export async function sendOtp(phone: string, ip: string, now = new Date(), channel?: OtpChannel) {
  const channels = otpChannels();
  if (!channels.available) throw new ServiceError(503, "otp_unavailable", "Login by SMS isn't available right now. Please try again later.");
  const prev = await repo.otps.get(phone);
  if (prev) {
    const wait = RESEND_SEC - Math.floor((now.getTime() - new Date(prev.sentAt).getTime()) / 1000);
    if (wait > 0) throw new ServiceError(429, "otp_cooldown", `Please wait ${wait}s before asking for another code`, { retryAfter: wait });
  }
  await rateLimit(`otp:phone:${phone}`, 5, 60 * 60_000, "Too many codes requested for this number. Try again in an hour.", now);
  await rateLimit(`otp:ip:${ip}`, 20, 60 * 60_000, "Too many codes requested. Try again later.", now);
  await rateLimit("otp:global", config.otpGlobalHourlyCap, 60 * 60_000, "Login by SMS is busy right now. Please try again in a few minutes.", now);

  const want = channel ?? channels.preferred;
  // A test account with a fixed code (FIXED_LOGIN_CODES; never in a real production setup): nothing is sent.
  const fixed = config.fixedLoginCode(phone);
  if (fixed) {
    await repo.otps.put(phone, { codeHash: hashCode(phone, fixed), expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(), attempts: 0, sentAt: now.toISOString() });
    return { sent: true, resendInSec: RESEND_SEC, channel: "sms" as OtpChannel, expiresInMin: Math.round(OTP_TTL_MS / 60_000), channels: { sms: channels.sms, whatsapp: channels.whatsapp } };
  }
  const code = randomDigits(6);
  await repo.otps.put(phone, { codeHash: hashCode(phone, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(), attempts: 0, sentAt: now.toISOString() });
  let sent: Awaited<ReturnType<typeof deliverLoginCode>>;
  try {
    sent = await deliverLoginCode(phone, code, want);
  } catch (e) {
    // Nothing reached the person, so don't leave a live code (or a resend cooldown) behind.
    await repo.otps.remove(phone);
    throw e;
  }
  await repo.otps.setDelivery(phone, { channel: sent.channel, deliveryRef: sent.ref, expiresAt: new Date(now.getTime() + ttlMs(sent.via)).toISOString() });
  return {
    sent: true,
    resendInSec: RESEND_SEC,
    channel: sent.channel,
    expiresInMin: Math.round(ttlMs(sent.via) / 60_000),
    /** Other ways the login screen can offer ("Get it by SMS"). */
    channels: { sms: channels.sms, whatsapp: channels.whatsapp },
    // Development mode returns the code so the login screen can show it; real providers never do.
    ...(sent.via === "dev" ? { devCode: code } : {}),
  };
}

/**
 * WhatsApp reported (on the status webhook) that a login code message failed, e.g. 131026 when the
 * number isn't on WhatsApp. If that code is still the live one, send a fresh code by SMS. Codes are
 * stored only as hashes, so the old one can't be re-sent. Safe to call twice: once the code is
 * replaced its message id no longer matches.
 */
export async function whatsappOtpFailed(ref: string, reason: string, now = new Date()): Promise<"sms_sent" | "ignored" | "no_sms"> {
  const found = await repo.otps.byDeliveryRef(ref);
  if (!found || found.rec.channel !== "whatsapp" || new Date(found.rec.expiresAt).getTime() < now.getTime()) return "ignored";
  const { phone } = found;
  if (phone.startsWith("claim:")) return "ignored";
  const provider = smsProvider();
  if (provider === "none") {
    console.warn(`[otp:whatsapp] message failed (${reason}) and no SMS provider is set; the person must ask again`);
    return "no_sms";
  }
  try {
    await rateLimit(`otp:fallback:${phone}`, 3, 60 * 60_000, "Too many fallback codes for this number.", now);
    await rateLimit("otp:global", config.otpGlobalHourlyCap, 60 * 60_000, "Login by SMS is busy right now.", now);
  } catch {
    console.warn(`[otp:whatsapp] fallback for ${phone.slice(0, 2)}******${phone.slice(-2)} skipped: rate limited`);
    return "ignored";
  }
  const code = randomDigits(6);
  await repo.otps.put(phone, { codeHash: hashCode(phone, code), expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(), attempts: 0, sentAt: found.rec.sentAt });
  try {
    const channel = await deliverOtp(provider, phone, code, "sms");
    await repo.otps.setDelivery(phone, { channel, deliveryRef: null, expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString() });
  } catch (e) {
    await repo.otps.remove(phone);
    console.error("[otp:whatsapp] SMS fallback failed", e);
    return "ignored";
  }
  console.info(`[otp:whatsapp] message failed (${reason}); sent a new code by SMS`);
  return "sms_sent";
}

export async function verifyOtp(phone: string, code: string, ip: string, now = new Date()): Promise<{ user: User; isNew: boolean }> {
  await rateLimit(`otp-verify:ip:${ip}`, 30, 15 * 60_000, "Too many attempts. Try again in a few minutes.", now);
  const rec = await repo.otps.get(phone);
  if (!rec || new Date(rec.expiresAt).getTime() < now.getTime()) throw badRequest("That code has expired. Ask for a new one.", "otp_expired");
  // Use up an attempt atomically *before* comparing, so parallel guesses can't exceed the limit.
  if (!(await repo.otps.reserveAttempt(phone, MAX_ATTEMPTS))) {
    await repo.otps.remove(phone);
    throw badRequest("Too many wrong attempts. Ask for a new code.", "otp_locked");
  }
  if (!safeEqual(rec.codeHash, hashCode(phone, code))) {
    const last = rec.attempts + 1 >= MAX_ATTEMPTS;
    if (last) await repo.otps.remove(phone);
    throw badRequest(last ? "Too many wrong attempts. Ask for a new code." : "That code didn't match. Try again.", "otp_invalid");
  }
  await repo.otps.remove(phone);

  let user = await repo.users.byPhone(phone);
  if (!user) {
    user = await repo.users.insert({
      id: newId("u"),
      phone,
      name: null,
      gender: null,
      dob: null,
      cityId: null,
      interests: [],
      role: "user",
      saved: [],
      createdAt: now.toISOString(),
    });
  }
  if (user.role !== "admin" && config.superadminPhones().has(phone)) {
    user = (await repo.users.update(user.id, { role: "admin" })) ?? user;
  }
  await activateInvites(user);
  return { user, isNew: !user.name };
}
