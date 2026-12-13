import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListingTermsSchema, RichDocSchema, richTextToPlain, type EventListingInput, type HoldRequest, type ListingTerms, type User } from "@/contracts";
import { RichText } from "@/components/ui/rich-text";
import { repo } from "@/repositories";
import { addDays, todayIST } from "@/lib/time";
import { makeUser, setupTestDb } from "@/test/db";
import { attendee, makeListing } from "@/test/fixtures";
import { holdBooking, payBooking } from "./bookings";
import { ServiceError } from "./errors";
import { getListingInput, resolveHostContext, saveListing } from "./host";

setupTestDb();

async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return { status: e.status, code: e.code, message: e.message };
    throw e;
  }
  return null;
}

const TERMS: ListingTerms = {
  requireAccept: true,
  doc: [
    { type: "h", spans: [{ text: "Entry" }] },
    { type: "p", spans: [{ text: "Carry a " }, { text: "photo ID", b: true }, { text: ". See " }, { text: "our FAQ", href: "https://example.com/faq" }] },
    { type: "ul", items: [[{ text: "No outside food" }], [{ text: "18+ only", i: true }]] },
  ],
};

const hold = (targetId: string, ticketTypeId: string, extra: Partial<HoldRequest> = {}): HoldRequest => ({
  kind: "listing",
  targetId,
  tickets: [{ ticketTypeId, qty: 1 }],
  attendee: attendee(),
  ...extra,
});

describe("rich-text terms: stored as a document, never as HTML", () => {
  it("drops unknown keys, refuses script links, and renders markup as text", () => {
    const parsed = RichDocSchema.parse([{ type: "p", spans: [{ text: "<img src=x onerror=alert(1)><script>alert(1)</script>", html: "<b onclick=x>", style: "x" }], onclick: "x" }]);
    expect(parsed).toEqual([{ type: "p", spans: [{ text: "<img src=x onerror=alert(1)><script>alert(1)</script>" }] }]);
    for (const href of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>", " vbscript:x", "//evil.com"]) {
      expect(RichDocSchema.safeParse([{ type: "p", spans: [{ text: "x", href }] }]).success).toBe(false);
    }
    expect(RichDocSchema.safeParse([{ type: "div", spans: [] }]).success).toBe(false);

    const html = renderToStaticMarkup(createElement(RichText, { doc: parsed }));
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");

    const ok = renderToStaticMarkup(createElement(RichText, { doc: TERMS.doc }));
    expect(ok).toContain("<strong>photo ID</strong>");
    expect(ok).toContain('href="https://example.com/faq"');
    expect(ok).toContain('rel="noopener noreferrer nofollow ugc"');
    expect(ok).toContain("<em>18+ only</em>");
  });

  it("caps the length and gives a plain-text version", () => {
    expect(ListingTermsSchema.safeParse({ requireAccept: false, doc: [{ type: "p", spans: [{ text: "x".repeat(4000) }, { text: "y".repeat(4000) }, { text: "z".repeat(3000) }] }] }).success).toBe(false);
    expect(richTextToPlain(TERMS.doc, { bullets: true })).toBe("Entry\nCarry a photo ID. See our FAQ\n- No outside food\n- 18+ only");
  });
});

describe("terms at checkout", () => {
  it("a listing that requires agreement refuses a hold without it, and records when the guest agreed", async () => {
    const u = await makeUser();
    const { listing, tickets } = await makeListing({ listing: { terms: TERMS } });
    expect((await repo.listings.byId(listing.id))!.terms).toEqual(TERMS);

    expect(await err(holdBooking(u.id, hold(listing.id, tickets[0].id)))).toMatchObject({ status: 400, code: "terms_required" });
    expect(await err(holdBooking(u.id, hold(listing.id, tickets[0].id, { acceptTerms: false })))).toMatchObject({ status: 400, code: "terms_required" });

    const now = new Date();
    const b = await holdBooking(u.id, hold(listing.id, tickets[0].id, { acceptTerms: true }), now);
    expect((await repo.bookings.byId(b.id))!.termsAcceptedAt).toBe(now.toISOString());
    // Paying keeps the record.
    await payBooking(u.id, b.id, { method: "upi", outcome: "success" });
    expect(await repo.bookings.byId(b.id)).toMatchObject({ status: "confirmed", termsAcceptedAt: now.toISOString() });
  });

  it("free places (confirmed at the hold) need agreement too", async () => {
    const u = await makeUser();
    const { listing, tickets } = await makeListing({ listing: { terms: TERMS }, tickets: [{ price: 0 }] });
    expect(await err(holdBooking(u.id, hold(listing.id, tickets[0].id)))).toMatchObject({ code: "terms_required" });
    const b = await holdBooking(u.id, hold(listing.id, tickets[0].id, { acceptTerms: true }));
    expect(b.status).toBe("confirmed");
    expect((await repo.bookings.byId(b.id))!.termsAcceptedAt).toBeTruthy();
  });

  it("terms shown for information only, or none at all, don't block booking", async () => {
    const u = await makeUser();
    for (const terms of [{ ...TERMS, requireAccept: false }, { requireAccept: true, doc: [{ type: "p" as const, spans: [{ text: "  " }] }] }, null]) {
      const { listing, tickets } = await makeListing({ listing: { terms } });
      const b = await holdBooking(u.id, hold(listing.id, tickets[0].id));
      expect((await repo.bookings.byId(b.id))!.termsAcceptedAt ?? null).toBeNull();
    }
  });
});

describe("terms in the host wizard", () => {
  const input = (terms: ListingTerms | null): EventListingInput => ({
    kind: "event",
    title: "Terms Test Night",
    categoryId: "cat_events",
    subcategoryId: null,
    summary: "A brand new integration test show",
    description: "A long enough description for the listing wizard to accept it without complaint.",
    ageLimit: "18+",
    languages: ["English"],
    areaId: "a_mumbai_bandra-west",
    venueName: "Test Hall",
    address: "12 Hill Road, Bandra West",
    media: [],
    templateId: "tpl_ticket_single",
    sessions: [{ date: addDays(todayIST(), 6), startMins: 1200, endMins: 1320, capacity: 0, label: "" }],
    tickets: [{ name: "Regular", description: "", price: 499, qty: 60, perOrderMax: 4, isPass: false, sessionIndex: null }],
    thingsToKnow: [],
    formFields: [],
    externalUrl: null,
    terms,
  });

  it("saves the terms, loads them back for editing, and stores empty terms as none", async () => {
    const ctx = (await resolveHostContext((await repo.users.byId("u_venue")) as User))!;
    const { id } = await saveListing(ctx, input(TERMS), false);
    expect((await repo.listings.byId(id))!.terms).toEqual(TERMS);
    expect(((await getListingInput(ctx, id)).input as EventListingInput).terms).toEqual(TERMS);

    await saveListing(ctx, input({ requireAccept: true, doc: [{ type: "p", spans: [] }] }), false, id);
    expect((await repo.listings.byId(id))!.terms ?? null).toBeNull();
    expect(((await getListingInput(ctx, id)).input as EventListingInput).terms).toBeNull();
  });
});
