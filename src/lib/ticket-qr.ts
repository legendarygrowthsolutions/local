import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";

/** The value the door scanner reads; the same as the QR on the ticket page (features/booking/ticket.tsx). */
export const ticketQrValue = (code: string) => `LOCAL:${code}`;

const W = 1200;
const H = 628;
const QR = 560;
const PAD = 132;
const ICON = 112;

let badge: Promise<Buffer> | null = null;
/** The tn icon on a white rounded tile, drawn over the middle of the QR. */
async function makeBadge() {
  const icon = await sharp(await readFile(join(process.cwd(), "public/brand/tonite-icon-tn.svg"))).resize(ICON, ICON).png().toBuffer();
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAD}" height="${PAD}"><rect width="${PAD}" height="${PAD}" rx="26" fill="#FFFFFF"/></svg>`;
  return sharp(Buffer.from(tile)).composite([{ input: icon, gravity: "centre" }]).png().toBuffer();
}

/**
 * The ticket QR for a WhatsApp image header: centred on a wide white image, because WhatsApp crops square ones, with
 * the tn icon in the middle. Error correction H (30%) is what lets the icon cover the centre and still scan.
 */
export async function ticketQrWide(code: string): Promise<Buffer> {
  badge ??= makeBadge().catch((e) => {
    badge = null;
    throw e;
  });
  const qr = await QRCode.toBuffer(ticketQrValue(code), { type: "png", errorCorrectionLevel: "H", margin: 2, width: QR, color: { dark: "#470937", light: "#FFFFFF" } });
  const marked = await sharp(qr).composite([{ input: await badge, gravity: "centre" }]).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: "#FFFFFF" } }).composite([{ input: marked, gravity: "centre" }]).removeAlpha().png().toBuffer();
}
