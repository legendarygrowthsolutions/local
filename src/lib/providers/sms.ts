import "server-only";
import { ServiceError } from "@/services/errors";
import { devServices } from "@/lib/dev-mode";
import { SITE_NAME } from "@/lib/utils";

export type OtpChannel = "sms" | "whatsapp";
export type SmsProvider = "dev" | "msg91" | "twilio" | "apitxt" | "none";
export type WhatsAppProvider = "meta" | "none";

const MESSAGE = (code: string) => {
  // Web OTP API format lets Android Chrome fill the code in automatically.
  const host = process.env.APP_HOST;
  return `${code} is your ${SITE_NAME} login code. It expires in 5 minutes.${host ? `\n\n@${host} #${code}` : ""}`;
};

async function post(url: string, init: RequestInit, provider: string) {
  let res: Response;
  try {
    res = await fetch(url, { ...init, method: "POST", signal: AbortSignal.timeout(10_000) });
  } catch (e) {
    console.error(`[sms:${provider}] network`, e);
    throw new ServiceError(502, "sms_failed", "We couldn't send your code. Please try again.");
  }
  const text = await res.text();
  if (!res.ok) {
    console.error(`[sms:${provider}]`, res.status, text.slice(0, 300));
    throw new ServiceError(502, "sms_failed", "We couldn't send your code. Please try again.");
  }
  return text;
}

/**
 * MSG91 (India): sends through a DLT-registered OTP flow template that has an `##otp##` variable.
 * Env: MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID. WhatsApp isn't wired for MSG91, so it falls back to SMS.
 */
async function msg91(phone: string, code: string): Promise<OtpChannel> {
  const authKey = process.env.MSG91_AUTH_KEY!;
  const templateId = process.env.MSG91_OTP_TEMPLATE_ID!;
  const text = await post(
    `${process.env.MSG91_API_BASE ?? "https://control.msg91.com"}/api/v5/flow`,
    { headers: { authkey: authKey, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ template_id: templateId, short_url: "0", recipients: [{ mobiles: `91${phone}`, otp: code }] }) },
    "msg91",
  );
  let type = "";
  try {
    type = (JSON.parse(text) as { type?: string }).type ?? "";
  } catch {}
  if (type && type !== "success") {
    console.error("[sms:msg91]", text.slice(0, 300));
    throw new ServiceError(502, "sms_failed", "We couldn't send your code. Please try again.");
  }
  return "sms";
}

/**
 * Twilio: SMS from TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID). WhatsApp needs an approved template:
 * TWILIO_WHATSAPP_FROM + TWILIO_WHATSAPP_CONTENT_SID (variable {{1}} = code); otherwise SMS is used.
 */
async function twilio(phone: string, code: string, channel: OtpChannel): Promise<OtpChannel> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const wa = channel === "whatsapp" && process.env.TWILIO_WHATSAPP_FROM && process.env.TWILIO_WHATSAPP_CONTENT_SID;
  const form = new URLSearchParams();
  if (wa) {
    form.set("To", `whatsapp:+91${phone}`);
    form.set("From", `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`);
    form.set("ContentSid", process.env.TWILIO_WHATSAPP_CONTENT_SID!);
    form.set("ContentVariables", JSON.stringify({ 1: code }));
  } else {
    form.set("To", `+91${phone}`);
    if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
    else form.set("From", process.env.TWILIO_FROM!);
    form.set("Body", MESSAGE(code));
  }
  await post(
    `${process.env.TWILIO_API_BASE ?? "https://api.twilio.com"}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
    { headers: { authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" }, body: form.toString() },
    "twilio",
  );
  return wa ? "whatsapp" : "sms";
}

/**
 * apitxt (India, no DLT of our own): their unified OTP API sends the code with their DLT-registered
 * header and default OTP text, or with one of our SMS templates when APITXT_TEMPLATE_ID is set.
 * Env: APITXT_AUTH_KEY. Limits on their side: 3 codes a minute and 15 s apart per number.
 * Only login and claim codes go through it; booking messages need another provider.
 */
async function apitxt(phone: string, code: string): Promise<OtpChannel> {
  const form = new URLSearchParams({ authkey: process.env.APITXT_AUTH_KEY!, mobile: `91${phone}`, otp: code, channel: "sms", country: "91" });
  if (process.env.APITXT_TEMPLATE_ID) form.set("template_id", process.env.APITXT_TEMPLATE_ID);
  const text = await post(
    `${process.env.APITXT_API_BASE ?? "https://apitxt.com"}/api/sendOTP`,
    { headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form.toString() },
    "apitxt",
  );
  let res: { status?: string; message?: string } = {};
  try {
    res = JSON.parse(text) as typeof res;
  } catch {}
  if (res.status !== "success") {
    console.error("[sms:apitxt]", text.slice(0, 300));
    throw new ServiceError(502, "sms_failed", "We couldn't send your code. Please try again.");
  }
  return "sms";
}

/** Minutes a WhatsApp code stays valid. Must equal `code_expiration_minutes` on the Meta template. */
export function whatsappOtpTtlMin() {
  const n = Number(process.env.META_WA_OTP_TTL_MIN);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

/** A refused WhatsApp send, with Meta's error code (e.g. 131037 display name not approved). */
export class WhatsAppSendError extends ServiceError {
  constructor(
    readonly metaCode: number | null,
    readonly detail: string,
  ) {
    super(502, "whatsapp_failed", "We couldn't send your code on WhatsApp. Please try again.");
  }
}

/**
 * WhatsApp Cloud API (Meta, direct): sends the approved Authentication template with the code in the
 * body and in its copy-code button. Env: META_WA_TOKEN (System User token), META_WA_PHONE_NUMBER_ID,
 * META_WA_OTP_TEMPLATE (default tonite_otp), META_WA_OTP_LANG (default en).
 * Returns Meta's message id: "accepted" is not "delivered"; failures after that arrive on the
 * status webhook (/api/webhooks/whatsapp), e.g. 131026 when the number isn't on WhatsApp.
 */
async function metaWhatsApp(phone: string, code: string): Promise<string | null> {
  const base = process.env.META_GRAPH_BASE ?? "https://graph.facebook.com";
  const version = process.env.META_GRAPH_VERSION ?? "v25.0";
  const url = `${base}/${version}/${encodeURIComponent(process.env.META_WA_PHONE_NUMBER_ID!)}/messages`;
  const payload = {
    messaging_product: "whatsapp",
    to: `91${phone}`,
    type: "template",
    template: {
      name: process.env.META_WA_OTP_TEMPLATE || "tonite_otp",
      language: { code: process.env.META_WA_OTP_LANG || "en" },
      components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ],
    },
  };
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.META_WA_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    throw new WhatsAppSendError(null, `network: ${(e as Error).message}`);
  }
  const text = await res.text();
  let json: { error?: { code?: number; message?: string }; messages?: { id?: string }[] } = {};
  try {
    json = JSON.parse(text) as typeof json;
  } catch {}
  if (!res.ok || json.error) throw new WhatsAppSendError(json.error?.code ?? null, `${res.status} ${json.error?.message ?? text.slice(0, 200)}`);
  return json.messages?.[0]?.id ?? null;
}

/** Whether login codes can go out on WhatsApp through Meta (OTP_WHATSAPP=meta plus credentials). */
let warnedWa = false;
export function whatsappProvider(): WhatsAppProvider {
  if (devServices() || process.env.OTP_WHATSAPP !== "meta") return "none";
  const need = ["META_WA_TOKEN", "META_WA_PHONE_NUMBER_ID"].filter((k) => !process.env[k]);
  if (need.length) {
    if (!warnedWa) console.error(`[whatsapp] OTP_WHATSAPP=meta but ${need.join(", ")} not set; WhatsApp codes are disabled`);
    warnedWa = true;
    return "none";
  }
  return "meta";
}

/** Which provider is configured. A provider missing its credentials counts as none (and is logged once). */
let warned = false;
export function smsProvider(): SmsProvider {
  if (devServices()) return "dev";
  const isProd = process.env.NODE_ENV === "production";
  const p = process.env.OTP_PROVIDER ?? (isProd ? "none" : "dev");
  const missing = (keys: string[]) => keys.filter((k) => !process.env[k]);
  let need: string[] = [];
  if (p === "msg91") need = missing(["MSG91_AUTH_KEY", "MSG91_OTP_TEMPLATE_ID"]);
  else if (p === "apitxt") need = missing(["APITXT_AUTH_KEY"]);
  else if (p === "twilio") need = missing(["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]).concat(process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID ? [] : ["TWILIO_FROM"]);
  else if (p !== "dev") return "none";
  if (need.length) {
    if (!warned) console.error(`[sms] OTP_PROVIDER=${p} but ${need.join(", ")} not set; login codes are disabled`);
    warned = true;
    return "none";
  }
  return p as SmsProvider;
}

/** Deliver a code over one SMS provider (or Twilio WhatsApp). Returns the channel actually used. */
export async function deliverOtp(provider: SmsProvider, phone: string, code: string, channel: OtpChannel): Promise<OtpChannel> {
  if (provider === "msg91") return msg91(phone, code);
  if (provider === "twilio") return twilio(phone, code, channel);
  if (provider === "apitxt") return apitxt(phone, code);
  if (provider === "dev") {
    console.info(`[otp] ${channel} ${phone.slice(0, 2)}******${phone.slice(-2)} → ${code}`);
    return channel;
  }
  throw new ServiceError(503, "otp_unavailable", "Login by SMS isn't available right now. Please try again later.");
}

export interface OtpDelivery {
  channel: OtpChannel;
  /** Which provider actually carried it ("meta" for WhatsApp Cloud API). */
  via: "meta" | SmsProvider;
  /** Provider message id when there is one (Meta `wamid…`), for matching status webhooks. */
  ref: string | null;
}

/** What can carry a login code right now. */
export function otpChannels() {
  const sms = smsProvider();
  const meta = whatsappProvider() === "meta";
  // Twilio can carry WhatsApp with its own template; the dev provider just logs either channel.
  const whatsapp = meta || sms === "dev" || (sms === "twilio" && !!process.env.TWILIO_WHATSAPP_FROM && !!process.env.TWILIO_WHATSAPP_CONTENT_SID);
  return {
    whatsapp,
    sms: sms !== "none",
    /** WhatsApp first when Meta is set up; otherwise whatever the SMS provider does. */
    preferred: (meta ? "whatsapp" : "sms") as OtpChannel,
    available: meta || sms !== "none",
  };
}

/**
 * Send a login code, WhatsApp first when asked (or when it's the only way), SMS when WhatsApp refuses.
 * A refusal Meta reports at send time (bad template, 131037 name pending, token, rate) falls straight
 * back to SMS; one reported later (131026 not on WhatsApp) comes in on the status webhook instead.
 */
export async function deliverLoginCode(phone: string, code: string, channel: OtpChannel): Promise<OtpDelivery> {
  const sms = smsProvider();
  const wa = whatsappProvider();
  if (wa === "meta" && (channel === "whatsapp" || sms === "none")) {
    try {
      return { channel: "whatsapp", via: "meta", ref: await metaWhatsApp(phone, code) };
    } catch (e) {
      const why = e instanceof WhatsAppSendError ? `${e.metaCode ?? "-"} ${e.detail}` : String(e);
      if (sms === "none") {
        console.error("[otp:whatsapp] refused, no SMS fallback:", why);
        throw e;
      }
      console.warn("[otp:whatsapp] refused, falling back to SMS:", why);
    }
    return { channel: await deliverOtp(sms, phone, code, "sms"), via: sms, ref: null };
  }
  return { channel: await deliverOtp(sms, phone, code, channel), via: sms, ref: null };
}
