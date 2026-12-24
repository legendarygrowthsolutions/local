import "server-only";
import QRCode from "qrcode";
import { ServiceError } from "@/services/errors";
import { COMPANY, SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/utils";
import { renderMessage, type MessageKind, type MessageVars } from "./messaging";
import { urlId } from "@/lib/url-id";

/**
 * Booking emails to guests, sent through Resend (https://resend.com/docs/api-reference/emails/send-email).
 *   RESEND_API_KEY   the API key. With it set, emails are sent for real, in development too.
 *   EMAIL_FROM       the sender. Defaults to `tonite <noreply@tonite.in>`; tonite.in must be verified in Resend.
 *   EMAIL_REPLY_TO   optional; where replies go. Defaults to the support address.
 * Without a key, development logs the email and reports it as sent; production skips it.
 */

export type EmailProvider = "resend" | "dev" | "none";

/** Nobody reads this inbox: replies go to the support address (EMAIL_REPLY_TO). */
export const emailFrom = () => process.env.EMAIL_FROM || "tonite <noreply@tonite.in>";

export function emailProvider(): EmailProvider {
  if (process.env.RESEND_API_KEY) return "resend";
  return process.env.NODE_ENV === "production" && process.env.DEV !== "1" ? "none" : "dev";
}

export interface EmailDelivery {
  status: "sent" | "skipped";
  provider: EmailProvider;
  ref: string | null;
  reason?: string;
  /** The plain-text version, kept in the notification log. */
  body: string;
}

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const esc = escapeHtml;

const SUBJECT: Partial<Record<MessageKind, (v: MessageVars) => string>> = {
  guest_confirmed: (v) => `You're in: ${v.title}`,
  guest_cancelled: (v) => `Booking ${v.code} cancelled: ${v.title}`,
  guest_rescheduled: (v) => `New time for ${v.title}`,
  guest_updated: (v) => `Update to your booking for ${v.title}`,
  guest_no_show: (v) => `Marked as a no-show: ${v.title}`,
  guest_payment_refunded: (v) => `Payment refunded, no ticket booked: ${v.title}`,
};

const HEADLINE: Partial<Record<MessageKind, string>> = {
  guest_confirmed: "You're in.",
  guest_cancelled: "Your booking is cancelled.",
  guest_rescheduled: "Your booking has moved.",
  guest_updated: "Your booking was updated.",
  guest_no_show: "You were marked as a no-show.",
  guest_payment_refunded: "We've refunded your payment.",
};

export interface EmailAttachment {
  filename: string;
  /** Base64. */
  content: string;
  content_type: string;
  /** Set for inline images: the HTML shows it with `cid:<content_id>`. */
  content_id?: string;
}

export interface BookingEmail {
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  /** Overrides the default Reply-To (the support address), e.g. the sender of a contact-form message. */
  replyTo?: string;
}

/** Kinds that leave the guest without a ticket. */
const NO_TICKET: ReadonlySet<MessageKind> = new Set<MessageKind>(["guest_cancelled", "guest_payment_refunded"]);

/** Kinds whose ticket is still good, so the email carries its QR code. */
const WITH_QR: ReadonlySet<MessageKind> = new Set<MessageKind>(["guest_confirmed", "guest_rescheduled", "guest_updated"]);

/** The value the door scanner reads; the same as the QR on the ticket page (features/booking/ticket.tsx). */
export const ticketQrValue = (code: string) => `LOCAL:${code}`;

const QR_CID = "ticket-qr";

/** The ticket QR as a PNG, attached inline: Gmail and Outlook show neither SVG nor data: images. */
async function ticketQr(code: string): Promise<EmailAttachment> {
  const png = await QRCode.toBuffer(ticketQrValue(code), { type: "png", errorCorrectionLevel: "M", margin: 2, width: 360, color: { dark: "#470937", light: "#FFFFFF" } });
  return { filename: `ticket-${code}.png`, content: png.toString("base64"), content_type: "image/png", content_id: QR_CID };
}

/** The email for one booking event. `link` opens the booking (its ticket, or what's left of it). */
export async function renderBookingEmail(kind: MessageKind, v: MessageVars, link: string): Promise<BookingEmail> {
  const subject = (SUBJECT[kind] ?? ((x: MessageVars) => `${x.title} · booking ${x.code}`))(v);
  const text = `${renderMessage(kind, v)}\n\n${NO_TICKET.has(kind) ? "Booking details" : "Your ticket"}: ${link}\n\nQuestions? Write to ${COMPANY.email}`;
  const rows: [string, string | undefined][] = [
    ["Event", v.title],
    ["When", v.when],
    ["Where", NO_TICKET.has(kind) || kind === "guest_no_show" ? undefined : v.venue],
    ["Booking ID", v.code],
    ["Sold by", v.seller ? `${v.seller} (paid to ${v.seller} through Razorpay)` : undefined],
    ["Due at the venue", v.due],
    ["What changed", v.change],
    ["Refund", v.refund],
  ];
  const cell = "padding:10px 0;border-bottom:1px solid #F1E3D0;font-size:15px;line-height:1.4;";
  const table = rows
    .filter((r): r is [string, string] => !!r[1])
    .map(([k, val]) => `<tr><td style="${cell}color:#6E5566;width:36%;vertical-align:top;">${esc(k)}</td><td style="${cell}color:#470937;font-weight:600;">${esc(val)}</td></tr>`)
    .join("");
  const note =
    kind === "guest_confirmed"
      ? "One code covers everyone on this booking. It's also on your ticket."
      : kind === "guest_rescheduled"
        ? "Your ticket and code stay the same."
        : kind === "guest_payment_refunded"
          ? "Your payment arrived after your hold ran out, so no ticket was booked. Please book again if you'd still like to come."
          : "";
  const qr = WITH_QR.has(kind) && v.code ? await ticketQr(v.code) : null;
  const qrBlock = qr
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 0;"><tr><td align="center" style="background:#FFFFFF;border:1px solid #F1E3D0;border-radius:16px;padding:18px 12px;">
<img src="cid:${QR_CID}" width="180" height="180" alt="QR code for booking ${esc(v.code)}" style="display:block;width:180px;height:180px;border:0;">
<div style="margin-top:10px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:18px;font-weight:700;letter-spacing:0.12em;color:#470937;">${esc(v.code)}</div>
<div style="margin-top:4px;font-size:13px;color:#6E5566;">Show this at the entrance</div>
</td></tr></table>`
    : "";
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#FFF7EB;font-family:'DM Sans',Helvetica,Arial,sans-serif;color:#470937;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(`${v.title} · ${v.when} · booking ${v.code}`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF7EB;"><tr><td align="center" style="padding:28px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
<tr><td style="padding:0 4px 18px;font-size:26px;font-weight:600;letter-spacing:-0.02em;color:#470937;">${esc(SITE_NAME)}</td></tr>
<tr><td style="background:#FFFDFA;border:1px solid #F1E3D0;border-radius:20px;padding:28px 24px;">
<h1 style="margin:0 0 6px;font-family:'Bodoni Moda',Georgia,'Times New Roman',serif;font-size:32px;line-height:1.1;font-weight:500;color:#470937;">${esc(HEADLINE[kind] ?? "About your booking")}</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#6E5566;">${v.customer ? `${esc(v.customer)}, here` : "Here"} are the details.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${table}</table>
${qrBlock}
${note ? `<p style="margin:18px 0 0;font-size:14px;line-height:1.5;color:#6E5566;">${esc(note)}</p>` : ""}
<p style="margin:24px 0 0;"><a href="${esc(link)}" style="display:inline-block;background:#FF6B00;color:#470937;font-size:15px;font-weight:700;text-decoration:none;padding:13px 22px;border-radius:12px;">${NO_TICKET.has(kind) ? "See booking details" : "Open your ticket"}</a></p>
</td></tr>
<tr><td style="padding:18px 4px 0;font-size:12px;line-height:1.6;color:#6E5566;">${esc(SITE_TAGLINE)}<br>Questions? Write to <a href="mailto:${esc(COMPANY.email)}" style="color:#470937;">${esc(COMPANY.email)}</a>. You are getting this because this address was given for booking ${esc(v.code)}.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text, ...(qr ? { attachments: [qr] } : {}) };
}

/** Where the booking opens on the site. */
export const bookingLink = (bookingId: string) => `${SITE_URL}/book/done/${urlId(bookingId)}`;

/**
 * Send one email. Throws ServiceError(502) when Resend refused it; returns `skipped` when there is no
 * key in production. `idempotencyKey` stops Resend sending the same message twice if a call is retried.
 */
const replyTo = () => {
  const a = process.env.EMAIL_REPLY_TO ?? COMPANY.email;
  return /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(a) ? a : null;
};

export async function deliverEmail(to: string, mail: BookingEmail, idempotencyKey: string, provider = emailProvider()): Promise<EmailDelivery> {
  if (provider === "dev") {
    console.info(`[email] ${to.replace(/^(.).*(@.*)$/, "$1***$2")} "${mail.subject}": ${mail.text.split("\n")[0]}`);
    return { status: "sent", provider, ref: `dev_${Date.now().toString(36)}`, body: mail.text };
  }
  if (provider === "none") return { status: "skipped", provider, ref: null, reason: "no email provider configured", body: mail.text };

  let res: Response;
  try {
    res = await fetch(`${process.env.RESEND_API_BASE ?? "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": idempotencyKey.slice(0, 256) },
      body: JSON.stringify({
        from: emailFrom(),
        to: [to],
        // Locally the support address is support@localhost, which the provider rejects: leave it out then.
        ...((mail.replyTo ?? replyTo()) ? { reply_to: mail.replyTo ?? replyTo() } : {}),
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    throw new ServiceError(502, "email_failed", `resend: ${(e as Error).message}`);
  }
  const raw = await res.text();
  if (!res.ok) throw new ServiceError(502, "email_failed", `resend ${res.status}: ${raw.slice(0, 200)}`);
  let ref: string | null = null;
  try {
    ref = (JSON.parse(raw) as { id?: string }).id ?? null;
  } catch {}
  return { status: "sent", provider, ref, body: mail.text };
}
