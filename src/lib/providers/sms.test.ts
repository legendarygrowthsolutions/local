import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverLoginCode, deliverOtp, otpChannels, smsProvider, whatsappProvider } from "./sms";

const ENV = [
  "OTP_PROVIDER", "MSG91_AUTH_KEY", "MSG91_OTP_TEMPLATE_ID", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM", "TWILIO_WHATSAPP_FROM", "TWILIO_WHATSAPP_CONTENT_SID", "APP_HOST",
  "APITXT_AUTH_KEY", "APITXT_TEMPLATE_ID", "APITXT_API_BASE",
  "OTP_WHATSAPP", "META_WA_TOKEN", "META_WA_PHONE_NUMBER_ID", "META_WA_OTP_TEMPLATE", "META_WA_OTP_LANG", "META_GRAPH_BASE", "META_GRAPH_VERSION",
];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) delete process.env[k];
});
const capture = (status = 200, body = '{"type":"success"}') => {
  const f = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("SMS provider selection", () => {
  it("is off when the chosen provider has no credentials", () => {
    process.env.OTP_PROVIDER = "msg91";
    expect(smsProvider()).toBe("none");
    Object.assign(process.env, { MSG91_AUTH_KEY: "k", MSG91_OTP_TEMPLATE_ID: "t" });
    expect(smsProvider()).toBe("msg91");
    process.env.OTP_PROVIDER = "twilio";
    expect(smsProvider()).toBe("none");
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15550001111" });
    expect(smsProvider()).toBe("twilio");
    process.env.OTP_PROVIDER = "carrier-pigeon";
    expect(smsProvider()).toBe("none");
  });
});

describe("MSG91", () => {
  it("sends through the DLT flow template with the code as a variable", async () => {
    Object.assign(process.env, { MSG91_AUTH_KEY: "auth-key", MSG91_OTP_TEMPLATE_ID: "tpl-1" });
    const f = capture();
    expect(await deliverOtp("msg91", "9876543210", "123456", "whatsapp")).toBe("sms");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://control.msg91.com/api/v5/flow");
    expect(init.headers).toMatchObject({ authkey: "auth-key" });
    expect(JSON.parse(String(init.body))).toEqual({ template_id: "tpl-1", short_url: "0", recipients: [{ mobiles: "919876543210", otp: "123456" }] });
  });
  it("turns provider errors into a retryable 502", async () => {
    Object.assign(process.env, { MSG91_AUTH_KEY: "k", MSG91_OTP_TEMPLATE_ID: "t" });
    capture(200, '{"type":"error","message":"template not approved"}');
    await expect(deliverOtp("msg91", "9876543210", "123456", "sms")).rejects.toMatchObject({ status: 502, code: "sms_failed" });
    capture(500, "oops");
    await expect(deliverOtp("msg91", "9876543210", "123456", "sms")).rejects.toMatchObject({ status: 502 });
  });
});

describe("Twilio", () => {
  it("sends an SMS with a Web OTP line", async () => {
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15550001111", APP_HOST: "tonite.example" });
    const f = capture(201, "{}");
    expect(await deliverOtp("twilio", "9876543210", "654321", "sms")).toBe("sms");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
    const form = new URLSearchParams(String(init.body));
    expect(form.get("To")).toBe("+919876543210");
    expect(form.get("From")).toBe("+15550001111");
    expect(form.get("Body")).toContain("654321");
    expect(form.get("Body")).toContain("@tonite.example #654321");
  });
  it("uses the approved WhatsApp template when configured, SMS otherwise", async () => {
    Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15550001111" });
    capture(201, "{}");
    expect(await deliverOtp("twilio", "9876543210", "111222", "whatsapp")).toBe("sms");
    Object.assign(process.env, { TWILIO_WHATSAPP_FROM: "+15550002222", TWILIO_WHATSAPP_CONTENT_SID: "HX1" });
    const f = capture(201, "{}");
    expect(await deliverOtp("twilio", "9876543210", "111222", "whatsapp")).toBe("whatsapp");
    const form = new URLSearchParams(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(form.get("To")).toBe("whatsapp:+919876543210");
    expect(form.get("ContentSid")).toBe("HX1");
    expect(JSON.parse(form.get("ContentVariables")!)).toEqual({ 1: "111222" });
  });
});

describe("over real HTTP (local stub servers)", () => {
  it("MSG91 and Twilio requests arrive with the right auth and payload", async () => {
    const { createServer } = await import("node:http");
    const seen: { url: string; headers: Record<string, unknown>; body: string }[] = [];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push({ url: req.url!, headers: req.headers, body });
        res.writeHead(req.url!.includes("Messages.json") ? 201 : 200, { "content-type": "application/json" });
        res.end(req.url!.includes("flow") ? '{"type":"success"}' : '{"sid":"SM1"}');
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      Object.assign(process.env, {
        MSG91_AUTH_KEY: "k1", MSG91_OTP_TEMPLATE_ID: "t1", MSG91_API_BASE: base,
        TWILIO_ACCOUNT_SID: "AC9", TWILIO_AUTH_TOKEN: "tok9", TWILIO_FROM: "+15550009999", TWILIO_API_BASE: base,
      });
      expect(await deliverOtp("msg91", "9123456789", "424242", "sms")).toBe("sms");
      expect(await deliverOtp("twilio", "9123456789", "434343", "sms")).toBe("sms");
      expect(seen[0]).toMatchObject({ url: "/api/v5/flow", headers: { authkey: "k1" } });
      expect(JSON.parse(seen[0].body).recipients).toEqual([{ mobiles: "919123456789", otp: "424242" }]);
      expect(seen[1].url).toBe("/2010-04-01/Accounts/AC9/Messages.json");
      expect(seen[1].headers.authorization).toBe("Basic " + Buffer.from("AC9:tok9").toString("base64"));
      expect(new URLSearchParams(seen[1].body).get("To")).toBe("+919123456789");
    } finally {
      server.close();
      delete process.env.MSG91_API_BASE;
      delete process.env.TWILIO_API_BASE;
    }
  });
});

describe("DEV=1", () => {
  it("forces the dummy SMS service even when a real provider is configured", () => {
    Object.assign(process.env, { OTP_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "tok", TWILIO_FROM: "+15550001111" });
    expect(smsProvider()).toBe("twilio");
    process.env.DEV = "1";
    try {
      expect(smsProvider()).toBe("dev");
    } finally {
      delete process.env.DEV;
    }
  });
});

describe("WhatsApp via Meta Cloud API", () => {
  const META = { OTP_WHATSAPP: "meta", META_WA_TOKEN: "test-token", META_WA_PHONE_NUMBER_ID: "100200300" };
  const MSG91 = { OTP_PROVIDER: "msg91", MSG91_AUTH_KEY: "k", MSG91_OTP_TEMPLATE_ID: "t" };
  const accepted = () => new Response('{"messaging_product":"whatsapp","messages":[{"id":"wamid.TEST1","message_status":"accepted"}]}', { status: 200 });
  const refused = (code: number) => new Response(JSON.stringify({ error: { code, message: "refused" } }), { status: 400 });

  it("is on only with OTP_WHATSAPP=meta and its credentials", () => {
    expect(whatsappProvider()).toBe("none");
    process.env.OTP_WHATSAPP = "meta";
    expect(whatsappProvider()).toBe("none");
    Object.assign(process.env, META);
    expect(whatsappProvider()).toBe("meta");
  });

  it("prefers WhatsApp when Meta is set up and works with no SMS provider at all", () => {
    process.env.OTP_PROVIDER = "none";
    expect(otpChannels()).toMatchObject({ available: false });
    Object.assign(process.env, META);
    expect(otpChannels()).toEqual({ whatsapp: true, sms: false, preferred: "whatsapp", available: true });
    Object.assign(process.env, MSG91);
    expect(otpChannels()).toEqual({ whatsapp: true, sms: true, preferred: "whatsapp", available: true });
  });

  it("sends the Authentication template with the code in the body and the copy-code button", async () => {
    Object.assign(process.env, META);
    const f = vi.fn(async () => accepted());
    vi.stubGlobal("fetch", f);
    expect(await deliverLoginCode("9876543210", "246810", "whatsapp")).toEqual({ channel: "whatsapp", via: "meta", ref: "wamid.TEST1" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v25.0/100200300/messages");
    expect(init.headers).toMatchObject({ authorization: "Bearer test-token" });
    expect(JSON.parse(String(init.body))).toEqual({
      messaging_product: "whatsapp",
      to: "919876543210",
      type: "template",
      template: {
        name: "tonite_otp",
        language: { code: "en" },
        components: [
          { type: "body", parameters: [{ type: "text", text: "246810" }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "246810" }] },
        ],
      },
    });
  });

  it("falls back to SMS when WhatsApp refuses at send time", async () => {
    Object.assign(process.env, META, MSG91);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn(async (url: string) => (url.includes("graph.facebook.com") ? refused(131037) : new Response('{"type":"success"}')));
    vi.stubGlobal("fetch", f);
    expect(await deliverLoginCode("9876543210", "135790", "whatsapp")).toEqual({ channel: "sms", via: "msg91", ref: null });
    expect(f).toHaveBeenCalledTimes(2);
    expect(String((f.mock.calls[1] as unknown as [string])[0])).toContain("msg91");
  });

  it("without an SMS provider a WhatsApp refusal is the error", async () => {
    Object.assign(process.env, META, { OTP_PROVIDER: "none" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => refused(131037)));
    await expect(deliverLoginCode("9876543210", "135790", "whatsapp")).rejects.toMatchObject({ status: 502, code: "whatsapp_failed", metaCode: 131037 });
  });

  it("asking for SMS skips WhatsApp; with no SMS provider the code still goes by WhatsApp", async () => {
    Object.assign(process.env, META, MSG91);
    let f = vi.fn(async () => new Response('{"type":"success"}'));
    vi.stubGlobal("fetch", f);
    expect(await deliverLoginCode("9876543210", "112233", "sms")).toEqual({ channel: "sms", via: "msg91", ref: null });
    expect(String((f.mock.calls[0] as unknown as [string])[0])).toContain("msg91");
    process.env.OTP_PROVIDER = "none";
    f = vi.fn(async () => accepted());
    vi.stubGlobal("fetch", f);
    expect(await deliverLoginCode("9876543210", "112233", "sms")).toEqual({ channel: "whatsapp", via: "meta", ref: "wamid.TEST1" });
  });

  it("DEV=1 never calls Meta", () => {
    Object.assign(process.env, META);
    process.env.DEV = "1";
    try {
      expect(whatsappProvider()).toBe("none");
      expect(otpChannels().preferred).toBe("sms");
    } finally {
      delete process.env.DEV;
    }
  });
});

describe("apitxt", () => {
  it("needs its key, then sends the code through the OTP API by SMS", async () => {
    process.env.OTP_PROVIDER = "apitxt";
    expect(smsProvider()).toBe("none");
    process.env.APITXT_AUTH_KEY = "test-key";
    expect(smsProvider()).toBe("apitxt");
    const f = capture(200, '{"status":"success","message":"Sms OTP Sent Successfully","data":{"request_id":"SMS-OTP-1"}}');
    expect(await deliverOtp("apitxt", "9876543210", "314159", "whatsapp")).toBe("sms");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://apitxt.com/api/sendOTP");
    const form = new URLSearchParams(String(init.body));
    expect(Object.fromEntries(form)).toEqual({ authkey: "test-key", mobile: "919876543210", otp: "314159", channel: "sms", country: "91" });
    // The key travels in the body, never the URL.
    expect(url).not.toContain("test-key");
    process.env.APITXT_TEMPLATE_ID = "42";
    const g = capture(200, '{"status":"success"}');
    await deliverOtp("apitxt", "9876543210", "314159", "sms");
    expect(new URLSearchParams(String((g.mock.calls[0] as unknown as [string, RequestInit])[1].body)).get("template_id")).toBe("42");
  });

  it("turns apitxt errors (200 with status error, 429 cooldown) into a retryable 502", async () => {
    process.env.APITXT_AUTH_KEY = "k";
    vi.spyOn(console, "error").mockImplementation(() => {});
    capture(200, '{"status":"error","message":"Insufficient balance","code":402}');
    await expect(deliverOtp("apitxt", "9876543210", "111111", "sms")).rejects.toMatchObject({ status: 502, code: "sms_failed" });
    capture(429, '{"status":"error","message":"Please wait 15 seconds","code":429}');
    await expect(deliverOtp("apitxt", "9876543210", "111111", "sms")).rejects.toMatchObject({ status: 502 });
  });

  it("is the fallback when WhatsApp refuses", async () => {
    Object.assign(process.env, { OTP_WHATSAPP: "meta", META_WA_TOKEN: "t", META_WA_PHONE_NUMBER_ID: "1", OTP_PROVIDER: "apitxt", APITXT_AUTH_KEY: "k" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn(async (url: string) =>
      url.includes("graph.facebook.com") ? new Response('{"error":{"code":131037,"message":"display name"}}', { status: 400 }) : new Response('{"status":"success"}'),
    );
    vi.stubGlobal("fetch", f);
    expect(await deliverLoginCode("9876543210", "271828", "whatsapp")).toEqual({ channel: "sms", via: "apitxt", ref: null });
    expect(String((f.mock.calls[1] as unknown as [string])[0])).toBe("https://apitxt.com/api/sendOTP");
  });
});
