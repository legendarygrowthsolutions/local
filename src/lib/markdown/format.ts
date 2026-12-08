import type { ListingCard } from "@/contracts";
import { SITE_URL } from "@/lib/utils";

/** Absolute URL on the public site. */
export const absUrl = (path: string) => new URL(path, SITE_URL).toString();

/** Escape text that goes inside a markdown link label or inline text (no HTML, no stray formatting). */
export function esc(text: string | null | undefined) {
  return (text ?? "")
    .replace(/\r?\n+/g, " ")
    .replace(/([\\`*_[\]<>])/g, "\\$1")
    .trim();
}

/** Multi-line prose (descriptions): keeps paragraphs, drops HTML-ish angle brackets. */
export function prose(text: string | null | undefined) {
  return (text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[<>]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const link = (label: string, path: string) => `[${esc(label)}](${absUrl(path)})`;

/** `- **Label:** value` lines, skipping empty values. */
export function facts(rows: [string, string | null | undefined | false][]) {
  return rows
    .filter((r): r is [string, string] => !!r[1])
    .map(([k, v]) => `- **${k}:** ${v}`)
    .join("\n");
}

/** One card as a list item: title link, then when · where · price. */
export function cardLine(c: ListingCard) {
  // Venues are their own "venue"; only events name where they happen.
  const where = [c.venueName !== c.title ? c.venueName : null, c.areaName].filter(Boolean).map(esc).join(", ");
  const bits = [esc(c.whenLabel), where, esc(c.priceLabel), c.urgency ? esc(c.urgency) : null].filter(Boolean);
  const label = c.subcategoryLabel ?? c.categoryLabel;
  return `- ${link(c.title, c.href)}${label ? ` (${esc(label)})` : ""} — ${bits.join(" · ")}`;
}

export function section(title: string, body: string | null | undefined) {
  const b = (body ?? "").trim();
  return b ? `## ${title}\n\n${b}` : "";
}

/** Join blocks with blank lines, dropping empty ones; always ends with a newline. */
export function doc(...blocks: (string | null | undefined | false)[]) {
  return blocks.filter((b): b is string => !!b && !!b.trim()).join("\n\n") + "\n";
}

/** Image URL usable outside the site, or null (fixture names without a host are skipped). */
export function imageUrl(media: string | undefined) {
  if (!media) return null;
  if (/^https?:\/\//.test(media)) return media;
  if (media.startsWith("/")) return absUrl(media);
  return null;
}
