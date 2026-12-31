import "server-only";
import type { Booking } from "@/contracts";
import { ServiceError } from "@/services/errors";
import { formatINR } from "@/lib/pricing";
import { formatDate, formatMins, istParts } from "@/lib/time";
import { ticketQrWide } from "@/lib/ticket-qr";

/**
 * The booking confirmation on WhatsApp, straight through Meta's Cloud API with the number that sends login codes:
 * an approved Utility template with the ticket QR as its image header and seven body variables.
 * Env: META_WA_TOKEN, META_WA_PHONE_NUMBER_ID, META_WA_BOOKING_TEMPLATE (default booking_confirmation),
 * META_WA_BOOKING_LANG (default en). Which events use it: services/listing-whatsapp.ts.
 */

/** Meta refuses empty variables, line breaks, tabs and runs of spaces. */
const clean = (s: string, max = 200) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

function paymentLine(b: Booking): string {
  const due = b.amountDue ?? 0;
  if (b.paymentMethod === "complimentary" || (b.price.total <= 0 && due <= 0)) return "Free";
  if (due <= 0) return `${formatINR(b.price.total)} paid`;
  const paid = b.price.total - due;
  return paid > 0 ? `${formatINR(paid)} paid, ${formatINR(due)} due at the venue` : `${formatINR(due)} due at the venue`;
}

/** {{1}}…{{7}} of the template: name, event, date, venue, tickets, payment, booking ID. The date is never "Today": the message is read later. */
export function bookingTemplateVars(b: Booking, userName?: string | null): string[] {
  const { ymd, mins } = istParts(new Date(b.startsAt));
  return [
    clean(b.attendee?.name || userName || "", 60) || "there",
    clean(b.title) || "Your booking",
    `${formatDate(ymd)} · ${formatMins(mins, { compact: true })}`,
    clean(b.venueName) || "To be announced",
    clean(b.items.map((i) => `${i.qty} × ${i.label}`).join(", "), 300) || "1",
    paymentLine(b),
    b.code,
  ];
}

async function graph(path: string, body: FormData | string): Promise<Record<string, unknown>> {
  const base = process.env.META_GRAPH_BASE ?? "https://graph.facebook.com";
  const url = `${base}/${process.env.META_GRAPH_VERSION ?? "v25.0"}/${encodeURIComponent(process.env.META_WA_PHONE_NUMBER_ID!)}/${path}`;
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.META_WA_TOKEN}`, ...(typeof body === "string" ? { "content-type": "application/json" } : {}) },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    text = await res.text();
  } catch (e) {
    throw new ServiceError(502, "message_failed", `meta ${path}: ${(e as Error).message}`);
  }
  let json: Record<string, unknown> & { error?: { code?: number; message?: string } } = {};
  try {
    json = JSON.parse(text) as typeof json;
  } catch {}
  if (!res.ok || json.error) throw new ServiceError(502, "message_failed", `meta ${path} ${json.error?.code ?? res.status}: ${json.error?.message ?? text.slice(0, 200)}`);
  return json;
}

/**
 * Send it. The QR is uploaded to Meta rather than linked, so no ticket sits at a public address. Returns Meta's message
 * id: accepted, not yet delivered. A later failure arrives on /api/webhooks/whatsapp.
 */
export async function sendBookingOnWhatsApp(phone: string, b: Booking, userName?: string | null): Promise<{ ref: string | null; body: string }> {
  const vars = bookingTemplateVars(b, userName);
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", "image/png");
  form.set("file", new Blob([new Uint8Array(await ticketQrWide(b.code))], { type: "image/png" }), "ticket.png");
  const { id } = (await graph("media", form)) as { id?: string };
  if (!id) throw new ServiceError(502, "message_failed", "meta media: no id returned");
  const sent = (await graph(
    "messages",
    JSON.stringify({
      messaging_product: "whatsapp",
      to: `91${phone}`,
      type: "template",
      template: {
        name: process.env.META_WA_BOOKING_TEMPLATE || "booking_confirmation",
        language: { code: process.env.META_WA_BOOKING_LANG || "en" },
        components: [
          { type: "header", parameters: [{ type: "image", image: { id } }] },
          { type: "body", parameters: vars.map((text) => ({ type: "text", text })) },
        ],
      },
    }),
  )) as { messages?: { id?: string }[] };
  return { ref: sent.messages?.[0]?.id ?? null, body: vars.join(" | ") };
}
