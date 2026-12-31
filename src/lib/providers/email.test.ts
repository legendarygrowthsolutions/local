import { afterEach, describe, expect, it, vi } from "vitest";
import { deliverEmail, emailFrom, emailProvider, renderBookingEmail } from "./email";
import { ticketQrValue } from "@/lib/ticket-qr";

const vars = { title: "Jazz <Night> & friends", when: "Sat, 12 Dec · 8 PM", venue: "The Loft", code: "TN123", customer: "Asha <b>" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("booking email", () => {
  it("escapes names and titles in the HTML and keeps them plain in the text", async () => {
    const mail = await renderBookingEmail("guest_confirmed", vars, "https://x.test/book/done/bk_1");
    expect(mail.subject).toBe("You're in: Jazz <Night> & friends");
    expect(mail.html).toContain("Jazz &lt;Night&gt; &amp; friends");
    expect(mail.html).not.toContain("<Night>");
    expect(mail.html).not.toContain("Asha <b>");
    expect(mail.html).toContain('href="https://x.test/book/done/bk_1"');
    expect(mail.text).toContain("TN123");
    expect(mail.text).toContain("https://x.test/book/done/bk_1");
  });

  it("attaches the ticket QR inline while the ticket is good, and not after a cancellation", async () => {
    const ok = await renderBookingEmail("guest_confirmed", vars, "https://x.test/b");
    expect(ok.html).toContain('src="cid:ticket-qr"');
    expect(ok.attachments).toHaveLength(1);
    const qr = ok.attachments![0];
    expect(qr).toMatchObject({ content_id: "ticket-qr", content_type: "image/png", filename: "ticket-TN123.png" });
    expect(Buffer.from(qr.content, "base64").subarray(1, 4).toString()).toBe("PNG");
    expect(ticketQrValue("LC7Q2KX")).toBe("LOCAL:LC7Q2KX");
    for (const kind of ["guest_cancelled", "guest_no_show", "guest_payment_refunded"] as const) {
      const m = await renderBookingEmail(kind, vars, "https://x.test/b");
      expect(m.attachments).toBeUndefined();
      expect(m.html).not.toContain("cid:");
    }
  });

  it("picks the provider from the environment", () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.DEV;
    expect(emailProvider()).toBe("none");
    vi.stubEnv("NODE_ENV", "development");
    expect(emailProvider()).toBe("dev");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "");
    expect(emailProvider()).toBe("resend");
    expect(emailFrom()).toBe("tonite <noreply@tonite.in>");
    vi.stubEnv("EMAIL_FROM", "tonite <tickets@x.test>");
    expect(emailFrom()).toBe("tonite <tickets@x.test>");
  });

  it("posts to Resend with the key, sender and an idempotency key", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "tonite <tickets@x.test>");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const mail = await renderBookingEmail("guest_confirmed", vars, "https://x.test/b");
    const d = await deliverEmail("asha@x.test", mail, "bk_1:confirmed:email");
    expect(d).toMatchObject({ status: "sent", provider: "resend", ref: "em_1" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_test");
    expect(headers["idempotency-key"]).toBe("bk_1:confirmed:email");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ from: "tonite <tickets@x.test>", to: ["asha@x.test"], subject: mail.subject });
    expect(body.attachments).toEqual([expect.objectContaining({ content_id: "ticket-qr", content_type: "image/png" })]);
  });

  it("reports a refusal from Resend as a failure, and sends nothing with no provider", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "tonite <tickets@x.test>");
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"message":"domain not verified"}', { status: 403 })));
    const mail = await renderBookingEmail("guest_cancelled", vars, "https://x.test/b");
    await expect(deliverEmail("asha@x.test", mail, "k")).rejects.toThrow(/resend 403/);
    expect(await deliverEmail("asha@x.test", mail, "k", "none")).toMatchObject({ status: "skipped", ref: null });
  });
});
