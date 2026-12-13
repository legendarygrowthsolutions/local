import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the square "tn" master (plum on tangerine); iOS applies its own corner mask. */
export default async function AppleIcon() {
  const svg = await readFile(join(process.cwd(), "public/brand/tonite-icon-tn-maskable.svg"));
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return new ImageResponse(<img src={`data:image/svg+xml;base64,${svg.toString("base64")}`} width={180} height={180} />, size);
}
