import { z } from "zod";

/**
 * Rich text stored as a small document tree, never as HTML. Guests' browsers only ever get text
 * nodes React escapes, so organiser-written content can't inject markup or scripts whatever the
 * editor sends. Used for an event's terms & conditions (Listing.terms).
 *
 * Blocks: paragraph, heading, bulleted or numbered list. Inline runs carry bold / italic /
 * underline and an optional link (http, https, mailto or tel only).
 */

export const SAFE_HREF = /^(https?:\/\/[^\s<>"]+|mailto:[^\s<>"]+|tel:\+?[\d\s-]{3,20})$/i;

export const RichSpanSchema = z.object({
  text: z.string().max(4000),
  b: z.literal(true).optional(),
  i: z.literal(true).optional(),
  u: z.literal(true).optional(),
  href: z.string().trim().max(500).regex(SAFE_HREF, "Links must start with https://, mailto: or tel:").optional(),
});
export type RichSpan = z.infer<typeof RichSpanSchema>;

const spans = z.array(RichSpanSchema).max(200);

export const RichBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("p"), spans }),
  z.object({ type: z.literal("h"), spans }),
  z.object({ type: z.enum(["ul", "ol"]), items: z.array(spans).min(1).max(60) }),
]);
export type RichBlock = z.infer<typeof RichBlockSchema>;

/** Most characters of text a document may hold (links and formatting don't count). */
export const RICH_TEXT_MAX = 10_000;

export const RichDocSchema = z
  .array(RichBlockSchema)
  .max(120)
  .refine((d) => richTextLength(d) <= RICH_TEXT_MAX, `Keep it under ${RICH_TEXT_MAX.toLocaleString("en-IN")} characters`);
export type RichDoc = z.infer<typeof RichDocSchema>;

const blockSpans = (b: RichBlock): RichSpan[][] => ("items" in b ? b.items : [b.spans]);

export function richTextLength(doc: RichBlock[]): number {
  return doc.reduce((n, b) => n + blockSpans(b).reduce((m, s) => m + s.reduce((k, x) => k + x.text.length, 0), 0), 0);
}

/** True when the document has no visible text. */
export function richTextIsEmpty(doc: RichBlock[] | null | undefined): boolean {
  return !doc || doc.every((b) => blockSpans(b).every((s) => s.every((x) => !x.text.trim())));
}

/** Plain text, one line per paragraph or list item (markdown feeds, search, notifications). */
export function richTextToPlain(doc: RichBlock[], opts: { bullets?: boolean } = {}): string {
  const line = (s: RichSpan[]) => s.map((x) => x.text).join("").trim();
  return doc
    .flatMap((b) =>
      "items" in b
        ? b.items.map((it, i) => (opts.bullets ? `${b.type === "ol" ? `${i + 1}.` : "-"} ${line(it)}` : line(it)))
        : [line(b.spans)],
    )
    .filter(Boolean)
    .join("\n");
}

/**
 * An event's terms & conditions. `requireAccept` adds an "I agree" checkbox to checkout; without it
 * the terms are only shown on the event page and at checkout.
 */
export const ListingTermsSchema = z.object({
  doc: RichDocSchema,
  requireAccept: z.boolean(),
});
export type ListingTerms = z.infer<typeof ListingTermsSchema>;

/** The terms a guest must agree to before booking, or null when there's nothing to agree to. */
export function termsToAccept(listing: { terms?: ListingTerms | null }): ListingTerms | null {
  const t = listing.terms;
  return t && t.requireAccept && !richTextIsEmpty(t.doc) ? t : null;
}
