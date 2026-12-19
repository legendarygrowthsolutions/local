import "server-only";
import type { User } from "@/contracts";
import { repo } from "@/repositories";
import type { GatewayAccountRecord, PaymentRecord } from "@/repositories/types";
import { config } from "@/lib/config";
import { randomToken } from "@/lib/crypto";
import { canSeal, open, seal } from "@/lib/secret-box";
import { SITE_URL } from "@/lib/utils";
import { razorpayFor, razorpayKeys, razorpayMode, type RazorpayClient, type RazorpayCreds } from "@/lib/providers/razorpay";
import { badRequest, notFound, ServiceError } from "./errors";

/**
 * Hosts' own Razorpay accounts. A host with an enabled account is paid directly: checkout for their
 * listings runs on their keys. Everyone else is paid through the platform's account.
 *
 * The rule the rest of the payment code relies on: a payment is pinned to the account that created
 * its order (`payments.gatewayHostId`), and every later step (verify, capture, refund) uses that
 * account, whatever the host's connection looks like by then.
 */

const credsOf = (a: GatewayAccountRecord): RazorpayCreds => ({ keyId: a.keyId, keySecret: open(a.keySecretEnc), webhookSecret: open(a.webhookSecretEnc) });

/** What an admin sees. Never includes a secret. */
export interface GatewayAccountView {
  connected: boolean;
  enabled: boolean;
  keyId: string | null;
  mode: "test" | "live" | null;
  webhookUrl: string | null;
  updatedAt: string | null;
  /** Whether guests are actually paying into this account right now, and if not, why. */
  inUse: boolean;
  notInUseReason: string | null;
  /** False in production without GATEWAY_SECRETS_KEY: nothing can be connected until it is set. */
  canConnect: boolean;
}

const webhookUrl = (token: string) => `${SITE_URL}/api/payments/razorpay/webhook/${token}`;

export /**
 * Why a stored account can't take new payments right now, or null if it can. Checked every time a
 * checkout starts, not only when the account is connected: the platform's keys and the secrets key
 * can both change afterwards (a database copied to another environment, a move from test to live).
 */
function unusable(a: GatewayAccountRecord): string | null {
  if (!a.enabled) return "Disconnected. Guests pay into the tonite account.";
  try {
    credsOf(a);
  } catch {
    return "The stored keys can't be read here (GATEWAY_SECRETS_KEY is different from when they were saved). Guests pay into the tonite account until the keys are entered again.";
  }
  const ours = process.env.RAZORPAY_KEY_ID ? razorpayMode(process.env.RAZORPAY_KEY_ID) : null;
  const theirs = razorpayMode(a.keyId);
  // A host's test keys beside our live keys would confirm real bookings on test cards.
  if (ours && theirs !== ours) return `These are ${theirs ?? "unknown"} keys but tonite is running on ${ours} keys. Guests pay into the tonite account until the host's ${ours} keys are entered.`;
  return null;
}

export function gatewayView(a: GatewayAccountRecord | null): GatewayAccountView {
  const live = config.paymentProvider() === "razorpay";
  const reason = !a ? null : (unusable(a) ?? (!live ? "Online payments aren't switched on here (the test gateway is in use), so this account isn't charged yet." : null));
  return {
    connected: !!a,
    enabled: !!a?.enabled,
    keyId: a?.keyId ?? null,
    mode: a ? razorpayMode(a.keyId) : null,
    webhookUrl: a ? webhookUrl(a.webhookToken) : null,
    updatedAt: a?.updatedAt ?? null,
    inUse: !!a && !reason,
    notInUseReason: reason,
    canConnect: canSeal(),
  };
}

export async function gatewayAccountView(hostId: string) {
  return gatewayView(await repo.gatewayAccounts.get(hostId));
}

export interface ConnectInput {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

/** Connect (or replace the keys of) a host's Razorpay account. The keys are checked against Razorpay first. */
export async function connectGatewayAccount(admin: User, hostId: string, input: ConnectInput, now = new Date()) {
  const host = await repo.hosts.byId(hostId);
  if (!host) throw notFound("Host not found");
  if (!canSeal()) throw new ServiceError(503, "secrets_key_missing", "Set GATEWAY_SECRETS_KEY on the server before connecting a host's Razorpay account.");
  const mode = razorpayMode(input.keyId);
  if (!mode) throw badRequest("That doesn't look like a Razorpay key ID. It starts with rzp_live_ or rzp_test_.", "bad_key_id");
  // A host's test keys beside our live keys would confirm real bookings on test cards.
  const ours = process.env.RAZORPAY_KEY_ID ? razorpayMode(process.env.RAZORPAY_KEY_ID) : null;
  if (ours && ours !== mode) throw badRequest(`These are ${mode} keys, but tonite is running on ${ours} keys. Use the host's ${ours} keys.`, "mode_mismatch");
  if (!ours && process.env.NODE_ENV === "production" && mode !== "live") throw badRequest("Use the host's live keys (rzp_live_…).", "mode_mismatch");
  if (input.keyId === process.env.RAZORPAY_KEY_ID) throw badRequest("That is tonite's own Razorpay key. Enter the host's.", "own_key");

  try {
    await razorpayFor({ keyId: input.keyId, keySecret: input.keySecret, webhookSecret: null }).ping();
  } catch (e) {
    if (e instanceof ServiceError && e.code === "gateway_error") throw badRequest("Razorpay didn't accept that key ID and secret. Check both and try again.", "bad_keys");
    throw e;
  }

  const existing = await repo.gatewayAccounts.get(hostId);
  // Replacing keys must stay inside the same Razorpay account: payments already taken are refunded
  // with whatever keys are on file, and another account's keys can't see them.
  if (existing && existing.keyId !== input.keyId) {
    const last = await repo.payments.lastCollectedBy(hostId);
    if (last) {
      try {
        await razorpayFor({ keyId: input.keyId, keySecret: input.keySecret, webhookSecret: null }).fetchPayment(last.ref);
      } catch (e) {
        if (e instanceof ServiceError && e.code === "gateway_error")
          throw badRequest("These keys belong to a different Razorpay account from the one already connected. Earlier payments couldn't be refunded with them, so they weren't saved.", "different_account");
        throw e;
      }
    }
  }
  const at = now.toISOString();
  await repo.gatewayAccounts.upsert({
    hostId,
    provider: "razorpay",
    keyId: input.keyId,
    keySecretEnc: seal(input.keySecret),
    webhookSecretEnc: seal(input.webhookSecret),
    // Kept across key changes so the URL already saved in the host's Razorpay dashboard keeps working.
    webhookToken: existing?.webhookToken ?? randomToken(24),
    enabled: true,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
    updatedBy: admin.id,
  });
  console.info("[gateway] connected", { hostId, keyId: input.keyId, by: admin.id, replaced: existing?.keyId ?? null });
  return gatewayAccountView(hostId);
}

/**
 * Switch a host's account off or back on. Off means new payments go to the platform's account. The
 * keys are kept either way: payments already taken through the account are refunded through it.
 */
export async function setGatewayAccountEnabled(admin: User, hostId: string, enabled: boolean, now = new Date()) {
  const a = await repo.gatewayAccounts.get(hostId);
  if (!a) throw notFound("This host has no Razorpay account connected");
  await repo.gatewayAccounts.setEnabled(hostId, enabled, admin.id, now.toISOString());
  console.info("[gateway]", enabled ? "enabled" : "disabled", { hostId, by: admin.id });
  return gatewayAccountView(hostId);
}

/** The account a new payment for this host should go to: theirs if connected and enabled, else the platform's. */
export async function gatewayForHost(hostId: string | null): Promise<{ client: RazorpayClient; gatewayHostId: string | null }> {
  const a = hostId ? await repo.gatewayAccounts.get(hostId) : null;
  if (a) {
    const why = unusable(a);
    if (!why) return { client: razorpayFor(credsOf(a)), gatewayHostId: a.hostId };
    // Never fail a guest's checkout over a host's connection: take the payment centrally and say so.
    if (a.enabled) console.error("[gateway] host account not usable, using the platform account", { hostId: a.hostId, why });
  }
  if (!config.platformRazorpay()) throw new ServiceError(503, "payments_unavailable", "Online payment isn't available for this event yet.");
  return { client: razorpayFor(razorpayKeys()), gatewayHostId: null };
}

/**
 * Whether a new booking of this host can be paid online right now: the host's own account is connected and usable, or
 * tonite's own account is configured. False on the test gateway too only when it's off (it always can).
 */
export async function canPayOnline(hostId: string | null): Promise<boolean> {
  const provider = config.paymentProvider();
  if (provider === "test") return true;
  if (provider !== "razorpay") return false;
  if (config.platformRazorpay()) return true;
  const a = hostId ? await repo.gatewayAccounts.get(hostId) : null;
  return !!a && !unusable(a);
}

/** The account that took this payment. Works after the host is disconnected, so refunds still go through. */
export async function gatewayForPayment(rec: Pick<PaymentRecord, "gatewayHostId">): Promise<RazorpayClient> {
  if (!rec.gatewayHostId) {
    if (!config.platformRazorpay()) throw new ServiceError(404, "not_found", "tonite's own Razorpay account isn't configured");
    return razorpayFor(razorpayKeys());
  }
  const a = await repo.gatewayAccounts.get(rec.gatewayHostId);
  if (!a) throw new ServiceError(502, "gateway_account_missing", "The Razorpay account that took this payment is no longer on file.");
  return razorpayFor(credsOf(a));
}

/** The host account behind a per-host webhook URL (enabled or not: late events still need settling). */
export async function gatewayForWebhookToken(token: string): Promise<{ client: RazorpayClient; hostId: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const a = await repo.gatewayAccounts.byWebhookToken(token);
  return a ? { client: razorpayFor(credsOf(a)), hostId: a.hostId } : null;
}
