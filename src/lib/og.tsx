import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { abs } from "@/lib/seo";

/**
 * Shared bits for the generated social share images (opengraph-image.tsx routes): brand fonts, colours,
 * the wordmark, and loading a listing's cover so Satori can draw it.
 */
export const OG_SIZE = { width: 1200, height: 630 };

export const OG = {
  bg: "#470937", // plum
  bg2: "#5A1247",
  bgRgb: "71,9,55",
  spark: "#FF6B00", // tangerine
  sparkInk: "#470937",
  brandSoft: "#FF8A33",
  cream: "#FFF0D9",
  muted: "#DFC3D0",
  soldOut: "#6E1D59",
  display: "Bodoni Moda",
  sans: "DM Sans",
} as const;

type OgFont = { name: string; data: Buffer; weight: 500 | 700; style: "normal" };

// Fonts don't depend on the request, so they're read once per server process.
// Headlines use Bodoni Moda when src/assets/og/bodonimoda-500.ttf is present; until that file is added they
// fall back to DM Sans bold under the same family name, so the routes don't need to know.
let fonts: Promise<OgFont[]> | null = null;
export function ogFonts() {
  const dir = join(process.cwd(), "src/assets/og");
  const font = (file: string, name: string, weight: 500 | 700) => readFile(join(dir, file)).then((data): OgFont => ({ name, data, weight, style: "normal" }));
  fonts ??= Promise.all([
    font("bodonimoda-500.ttf", OG.display, 500).catch(() => font("dmsans-700.ttf", OG.display, 700)),
    font("dmsans-500.ttf", OG.sans, 500),
    font("dmsans-700.ttf", OG.sans, 700),
  ]);
  return fonts;
}

// The tangerine wordmark, read once and inlined (Satori draws SVG images from a data URI).
let wordmark: Promise<string> | null = null;
export function ogWordmark() {
  wordmark ??= readFile(join(process.cwd(), "public/brand/tonite-wordmark-tangerine.svg")).then((svg) => `data:image/svg+xml;base64,${svg.toString("base64")}`);
  return wordmark;
}
const WORDMARK_RATIO = 1196 / 356;

export interface OgImage {
  src: string;
  width: number;
  height: number;
}

/** Pixel size from a PNG or JPEG header, the two formats Satori draws. */
function imageSize(b: Uint8Array): { type: "png" | "jpeg"; width: number; height: number } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { type: "png", width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      // SOF0–SOF15 hold the frame size (C4, C8 and CC are other tables).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: "jpeg", height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

/**
 * Fetch a listing's cover for the share image. Returns null (and the card falls back to the plain brand
 * layout) if it is missing, slow, too large, or a format Satori can't draw, such as WebP.
 */
export async function loadOgImage(media: string | undefined): Promise<OgImage | null> {
  if (!media) return null;
  try {
    const url = /^https?:\/\//.test(media) ? media : media.startsWith("/") ? abs(media) : null;
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { accept: "image/jpeg,image/png;q=0.9,*/*;q=0.5" } });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > 4_000_000) return null;
    const info = imageSize(bytes);
    if (!info || !info.width || !info.height) return null;
    return { src: `data:image/${info.type};base64,${Buffer.from(bytes).toString("base64")}`, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

/** The tonite wordmark for share images. `src` comes from ogWordmark(); `size` is its height in px. */
export function Wordmark({ src, size = 40 }: { src: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return <img src={src} width={Math.round(size * WORDMARK_RATIO)} height={size} style={{ width: Math.round(size * WORDMARK_RATIO), height: size }} />;
}

/** Font size that keeps a title within three lines of the text column. */
export function titleSize(title: string) {
  const n = title.length;
  return n <= 28 ? 70 : n <= 48 ? 58 : n <= 72 ? 48 : 40;
}

/**
 * Render as JPEG. A PNG of a photo poster runs 500–700 KB, and WhatsApp skips link previews whose image
 * is much over ~300 KB; JPEG brings it near 100 KB. Uses sharp (installed with Next for image
 * optimisation); if it isn't there the PNG goes out as is.
 */
export async function ogJpeg(element: React.ReactElement, options: ConstructorParameters<typeof ImageResponse>[1]) {
  const png = Buffer.from(await new ImageResponse(element, options).arrayBuffer());
  try {
    const sharp = (await import("sharp")).default;
    const jpg = await sharp(png).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
  } catch {
    return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
  }
}
