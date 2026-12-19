import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { repo } from "@/repositories";
import { setupTestDb } from "@/test/db";
import { sendOtp, verifyOtp, whatsappOtpFailed } from "./auth";
import { handleWhatsAppWebhook, verifyWhatsAppSubscription } from "./whatsapp-webhook";
import { ServiceError } from "./errors";

setupTestDb();
vi.spyOn(console, "info").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});

let seq = 0;
/** Unique phone + IP per test so rate-limit windows don't leak between tests. */
const fresh = () => {
  seq++;
  return { phone: `81${String(seq).padStart(8, "0")}`, ip: `10.0.0.${seq}` };
};
const sec = (t: Date, s: number) => new Date(t.getTime() + s * 1000);

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, extra: e.extra };
    throw e;
  }
  return null;
}

describe("sendOtp", () => {
  it("returns a 6-digit dev code and stores only a hash", async () => {
    const { phone, ip } = fresh();
    const r = await sendOtp(phone, ip);
    expect(r).toMatchObject({ sent: true, resendInSec: 30, channel: "sms", devCode: expect.stringMatching(/^\d{6}$/) });
    const rec = (await repo.otps.get(phone))!;
    expect(rec.attempts).toBe(0);
    expect(rec.codeHash).not.toContain(r.devCode!);
    expect(rec.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("enforces a 30s resend cooldown", async () => {
    const { phone, ip } = fresh();
    const t0 = new Date();
    await sendOtp(phone, ip, t0);
    expect(await code(sendOtp(phone, ip, sec(t0, 10)))).toMatchObject({ status: 429, code: "otp_cooldown", extra: { retryAfter: 20 } });
    await expect(sendOtp(phone, ip, sec(t0, 30))).resolves.toMatchObject({ sent: true });
  });

  it("limits a number to 5 codes per hour", async () => {
    const { phone, ip } = fresh();
    const t0 = new Date();
    for (let i = 0; i < 5; i++) await sendOtp(phone, ip, sec(t0, i * 31));
    expect(await code(sendOtp(phone, ip, sec(t0, 5 * 31)))).toMatchObject({ status: 429, code: "rate_limited" });
    // A new window opens after an hour.
    await expect(sendOtp(phone, ip, sec(t0, 3601))).resolves.toMatchObject({ sent: true });
  });

  it("limits an IP to 20 codes per hour across numbers", async () => {
    const ip = "10.9.9.9";
    const t0 = new Date();
    for (let i = 0; i < 20; i++) await sendOtp(`82${String(i).padStart(8, "0")}`, ip, t0);
    expect(await code(sendOtp("8299999999", ip, t0))).toMatchObject({ status: 429, code: "rate_limited" });
  });
});

describe("verifyOtp", () => {
  it("creates a new user on first verify (isNew) and the code is single-use", async () => {
    const { phone, ip } = fresh();
    const t0 = new Date();
    const { devCode } = await sendOtp(phone, ip, t0);
    expect(await repo.users.byPhone(phone)).toBeNull();
    const r = await verifyOtp(phone, devCode!, ip, sec(t0, 5));
    expect(r.isNew).toBe(true);
    expect(r.user).toMatchObject({ phone, name: null, role: "user", saved: [] });
    expect(await repo.users.byPhone(phone)).toMatchObject({ id: r.user.id });
    expect(await code(verifyOtp(phone, devCode!, ip, sec(t0, 6)))).toMatchObject({ status: 400, code: "otp_expired" });
  });

  it("SUPERADMIN_PHONES promotes those numbers to admin on sign-in, new or existing", async () => {
    const a = fresh();
    const b = fresh();
    const existing = await repo.users.insert({ id: `u_sa_${seq}`, phone: b.phone, name: "Existing", gender: null, dob: null, cityId: null, interests: [], role: "user", saved: [], following: [], createdAt: new Date().toISOString() });
    process.env.SUPERADMIN_PHONES = `+91 ${a.phone}, ${b.phone}`;
    try {
      const ra = await verifyOtp(a.phone, (await sendOtp(a.phone, a.ip)).devCode!, a.ip);
      expect(ra.user.role).toBe("admin");
      const rb = await verifyOtp(b.phone, (await sendOtp(b.phone, b.ip)).devCode!, b.ip);
      expect(rb.user).toMatchObject({ id: existing.id, role: "admin" });
    } finally {
      delete process.env.SUPERADMIN_PHONES;
    }
    // Anyone else stays a regular user.
    const c = fresh();
    expect((await verifyOtp(c.phone, (await sendOtp(c.phone, c.ip)).devCode!, c.ip)).user.role).toBe("user");
  });

  it("logs an existing user in (not new)", async () => {
    const ip = "10.1.2.3";
    const { devCode } = await sendOtp("9876543210", ip);
    const r = await verifyOtp("9876543210", devCode!, ip);
    expect(r).toMatchObject({ isNew: false, user: { id: "u_demo" } });
  });

  it("counts wrong guesses and locks after 5 (even the right code fails afterwards)", async () => {
    const { phone, ip } = fresh();
    const { devCode } = await sendOtp(phone, ip);
    const wrong = devCode === "000000" ? "111111" : "000000";
    for (let i = 1; i <= 4; i++) {
      expect(await code(verifyOtp(phone, wrong, ip))).toMatchObject({ status: 400, code: "otp_invalid" });
      expect((await repo.otps.get(phone))!.attempts).toBe(i);
    }
    expect(await code(verifyOtp(phone, wrong, ip))).toMatchObject({ status: 400, code: "otp_invalid" });
    expect(await repo.otps.get(phone)).toBeNull();
    expect(await code(verifyOtp(phone, devCode!, ip))).toMatchObject({ status: 400, code: "otp_expired" });
    expect(await repo.users.byPhone(phone)).toBeNull();
  });

  it("concurrent wrong guesses can't exceed the attempt budget", async () => {
    const { phone, ip } = fresh();
    const { devCode } = await sendOtp(phone, ip);
    const wrong = devCode === "000000" ? "111111" : "000000";
    const results = await Promise.all(Array.from({ length: 8 }, () => code(verifyOtp(phone, wrong, ip))));
    expect(results.every((r) => r?.status === 400)).toBe(true);
    expect(await code(verifyOtp(phone, devCode!, ip))).toMatchObject({ code: "otp_expired" });
  });

  it("rejects an expired code", async () => {
    const { phone, ip } = fresh();
    const t0 = new Date();
    const { devCode } = await sendOtp(phone, ip, t0);
    expect(await code(verifyOtp(phone, devCode!, ip, sec(t0, 5 * 60 + 1)))).toMatchObject({ status: 400, code: "otp_expired" });
  });

  it("a resend invalidates the previous code", async () => {
    const { phone, ip } = fresh();
    const t0 = new Date();
    const first = (await sendOtp(phone, ip, t0)).devCode!;
    const second = (await sendOtp(phone, ip, sec(t0, 31))).devCode!;
    if (first !== second) expect(await code(verifyOtp(phone, first, ip, sec(t0, 32)))).toMatchObject({ code: "otp_invalid" });
    await expect(verifyOtp(phone, second, ip, sec(t0, 33))).resolves.toMatchObject({ isNew: true });
  });

  it("limits verify attempts per IP (30 / 15 min)", async () => {
    const ip = "10.7.7.7";
    const t0 = new Date();
    for (let i = 0; i < 30; i++) expect(await code(verifyOtp("8300000000", "123456", ip, t0))).toMatchObject({ code: "otp_expired" });
    expect(await code(verifyOtp("8300000000", "123456", ip, t0))).toMatchObject({ status: 429, code: "rate_limited" });
  });

  it("activates pending team invites for the phone on login", async () => {
    // Seed: 9000000005 is invited as a manager at Smash Arena (h_mumbai_5).
    const ip = "10.3.3.3";
    const { devCode } = await sendOtp("9000000005", ip);
    const { user } = await verifyOtp("9000000005", devCode!, ip);
    const ms = await repo.members.listByUser(user.id);
    expect(ms).toEqual([expect.objectContaining({ hostId: "h_mumbai_5", role: "manager", status: "active", userId: user.id })]);
    expect(await repo.members.invitesForPhone("9000000005")).toEqual([]);
  });
});

describe("real SMS delivery", () => {
  it("never returns the code, and a failed send leaves no code or cooldown behind", async () => {
    const { vi } = await import("vitest");
    Object.assign(process.env, { OTP_PROVIDER: "msg91", MSG91_AUTH_KEY: "k", MSG91_OTP_TEMPLATE_ID: "t" });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response('{"type":"success"}', { status: 200 })));
      const ok = await sendOtp("9811100001", "10.9.9.1");
      expect(ok).toMatchObject({ sent: true, channel: "sms" });
      expect(ok).not.toHaveProperty("devCode");

      vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
      await expect(sendOtp("9811100002", "10.9.9.1")).rejects.toMatchObject({ status: 502 });
      expect(await repo.otps.get("9811100002")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      process.env.OTP_PROVIDER = "dev";
      delete process.env.MSG91_AUTH_KEY;
      delete process.env.MSG91_OTP_TEMPLATE_ID;
    }
  });
});

describe("WhatsApp first, SMS fallback", () => {
  const ENV = { OTP_WHATSAPP: "meta", META_WA_TOKEN: "test-token", META_WA_PHONE_NUMBER_ID: "100200300", OTP_PROVIDER: "msg91", MSG91_AUTH_KEY: "k", MSG91_OTP_TEMPLATE_ID: "t", META_WA_APP_SECRET: "app-secret" };
  let smsBodies: string[] = [];
  const fetchStub = (waOk = true) => {
    smsBodies = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.includes("graph.facebook.com")) {
          return waOk
            ? new Response(`{"messages":[{"id":"wamid.${Math.random().toString(36).slice(2)}"}]}`)
            : new Response('{"error":{"code":131037,"message":"display name pending"}}', { status: 400 });
        }
        smsBodies.push(String(init.body));
        return new Response('{"type":"success"}');
      }),
    );
  };
  const withEnv = async (fn: () => Promise<void>) => {
    Object.assign(process.env, ENV);
    try {
      await fn();
    } finally {
      vi.unstubAllGlobals();
      for (const k of Object.keys(ENV)) delete process.env[k];
      process.env.OTP_PROVIDER = "dev";
    }
  };
  const sign = (raw: string, secret = "app-secret") => "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  const failedStatus = (id: string, code = 131026) =>
    JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { statuses: [{ id, status: "failed", errors: [{ code, title: "Message undeliverable" }] }] } }] }] });

  it("sends by WhatsApp by default, records the message id and the template's 10-minute expiry", async () => {
    await withEnv(async () => {
      fetchStub();
      const { phone, ip } = fresh();
      const now = new Date("2026-12-13T10:00:00Z");
      const r = await sendOtp(phone, ip, now);
      expect(r).toMatchObject({ sent: true, channel: "whatsapp", expiresInMin: 10, channels: { sms: true, whatsapp: true } });
      expect(r).not.toHaveProperty("devCode");
      const rec = (await repo.otps.get(phone))!;
      expect(rec).toMatchObject({ channel: "whatsapp", deliveryRef: expect.stringMatching(/^wamid\./), expiresAt: "2026-12-13T10:10:00.000Z" });
    });
  });

  it("never shows the code on screen when Meta sent it, even with the dev SMS provider", async () => {
    await withEnv(async () => {
      process.env.OTP_PROVIDER = "dev";
      fetchStub();
      const { phone, ip } = fresh();
      const r = await sendOtp(phone, ip);
      expect(r).toMatchObject({ channel: "whatsapp", expiresInMin: 10 });
      expect(r).not.toHaveProperty("devCode");
      // Asking for SMS uses the dev provider: 5 minutes, and the code is shown.
      const other = fresh();
      expect(await sendOtp(other.phone, other.ip, new Date(), "sms")).toMatchObject({ channel: "sms", expiresInMin: 5, devCode: expect.any(String) });
    });
  });

  it("a WhatsApp refusal at send time goes out by SMS with the 5-minute expiry", async () => {
    await withEnv(async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      fetchStub(false);
      const { phone, ip } = fresh();
      const now = new Date("2026-12-13T10:00:00Z");
      expect(await sendOtp(phone, ip, now)).toMatchObject({ channel: "sms", expiresInMin: 5 });
      expect(smsBodies).toHaveLength(1);
      expect(await repo.otps.get(phone)).toMatchObject({ channel: "sms", deliveryRef: null, expiresAt: "2026-12-13T10:05:00.000Z" });
    });
  });

  it("a failed status on the webhook sends a new code by SMS, once, and the new code logs in", async () => {
    await withEnv(async () => {
      fetchStub();
      const { phone, ip } = fresh();
      await sendOtp(phone, ip);
      const ref = (await repo.otps.get(phone))!.deliveryRef!;
      const raw = failedStatus(ref);
      const res = await handleWhatsAppWebhook(raw, sign(raw));
      expect(res.handled).toEqual({ [ref]: "sms_sent" });
      expect(smsBodies).toHaveLength(1);
      const smsCode = (JSON.parse(smsBodies[0]) as { recipients: { otp: string }[] }).recipients[0].otp;
      expect(await repo.otps.get(phone)).toMatchObject({ channel: "sms", deliveryRef: null });
      // Meta retries: the replaced code no longer matches that message id.
      expect((await handleWhatsAppWebhook(raw, sign(raw))).handled).toEqual({ [ref]: "ignored" });
      expect(smsBodies).toHaveLength(1);
      const { user } = await verifyOtp(phone, smsCode, ip);
      expect(user.phone).toBe(phone);
    });
  });

  it("ignores unknown, delivered and expired messages", async () => {
    await withEnv(async () => {
      fetchStub();
      expect(await whatsappOtpFailed("wamid.unknown", "131026")).toBe("ignored");
      const { phone, ip } = fresh();
      const t = new Date("2026-12-13T10:00:00Z");
      await sendOtp(phone, ip, t);
      const ref = (await repo.otps.get(phone))!.deliveryRef!;
      const delivered = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: ref, status: "delivered" }] } }] }] });
      expect((await handleWhatsAppWebhook(delivered, sign(delivered))).handled).toEqual({});
      expect(await whatsappOtpFailed(ref, "131026", new Date("2026-12-13T10:11:00Z"))).toBe("ignored");
      expect(smsBodies).toHaveLength(0);
    });
  });

  it("rejects unsigned or wrongly signed webhooks and checks the verify token", async () => {
    await withEnv(async () => {
      const raw = failedStatus("wamid.x");
      await expect(handleWhatsAppWebhook(raw, null)).rejects.toMatchObject({ status: 401 });
      await expect(handleWhatsAppWebhook(raw, sign(raw, "other-secret"))).rejects.toMatchObject({ status: 401 });
      await expect(handleWhatsAppWebhook(raw + " ", sign(raw))).rejects.toMatchObject({ status: 401 });
      process.env.META_WA_VERIFY_TOKEN = "verify-me";
      try {
        expect(verifyWhatsAppSubscription(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "42" }))).toBe("42");
        expect(() => verifyWhatsAppSubscription(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "42" }))).toThrow();
      } finally {
        delete process.env.META_WA_VERIFY_TOKEN;
      }
    });
  });
});

describe("fixed login codes for test accounts (FIXED_LOGIN_CODES)", () => {
  it("signs the listed number in with its code, sends nothing, and leaves other numbers alone", async () => {
    process.env.FIXED_LOGIN_CODES = "9309172402:000000";
    try {
      const r = await sendOtp("9309172402", "203.0.113.70");
      expect(r).toMatchObject({ sent: true });
      expect(r).not.toHaveProperty("devCode");
      await expect(verifyOtp("9309172402", "123456", "203.0.113.70")).rejects.toMatchObject({ status: 400 });
      await expect(verifyOtp("9309172402", "000000", "203.0.113.70")).resolves.toMatchObject({ user: { phone: "9309172402" } });
      // Another number still gets a random code.
      const other = await sendOtp("9309172403", "203.0.113.71");
      expect(other.devCode).toMatch(/^\d{6}$/);
    } finally {
      delete process.env.FIXED_LOGIN_CODES;
    }
  });
});
