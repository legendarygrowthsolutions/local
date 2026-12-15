import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventListingInput, User } from "@/contracts";
import { repo } from "@/repositories";
import { addDays, todayIST } from "@/lib/time";
import { setupTestDb } from "@/test/db";
import { decideHost, decideListing } from "./admin";
import { resolveHostContext, saveListing } from "./host";
import { adminAlertInbox, flushReviewEmails, renderHostDecision, renderListingDecision, renderReviewAlert } from "./review-emails";
import { urlId } from "@/lib/url-id";

setupTestDb();

const HOST = "h_mumbai_5";
const ctxFor = async (userId: string) => (await resolveHostContext((await repo.users.byId(userId)) as User))!;
const input = (title: string, patch: Partial<EventListingInput> = {}): EventListingInput => ({
  kind: "event",
  title,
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
  tickets: [{ name: "Entry", description: "", price: 0, qty: 40, perOrderMax: 4, isPass: false, sessionIndex: null }],
  thingsToKnow: [],
  formFields: [],
  externalUrl: null,
  ...patch,
});

/** Every email handed to Resend since the last call, as { to, subject, text }. */
let sent: { to: string; subject: string; text: string }[] = [];
let failSends = false;
const drain = async () => {
  await flushReviewEmails();
  const out = sent;
  sent = [];
  return out;
};

beforeEach(async () => {
  sent = [];
  failSends = false;
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("ADMIN_ALERT_EMAIL_TO", "ops@x.test, founder@x.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      if (failSends) return new Response("nope", { status: 500 });
      const b = JSON.parse(init.body as string) as { to: string[]; subject: string; text: string };
      sent.push({ to: b.to[0], subject: b.subject, text: b.text });
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }),
  );
  await repo.hosts.update(HOST, { email: "host@x.test" });
});
afterEach(async () => {
  await flushReviewEmails();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("emails to superadmins when something needs review", () => {
  it("a submitted event emails every address once; drafts, private events and re-saves in review don't", async () => {
    const ctx = await ctxFor("u_venue");
    const draft = await saveListing(ctx, input("Alert Draft Night"), false);
    expect(draft.status).toBe("draft");
    expect(await drain()).toEqual([]);

    const submitted = await saveListing(ctx, input("Alert Draft Night"), true, draft.id);
    expect(submitted.status).toBe("review");
    const mails = await drain();
    expect(mails.map((m) => m.to)).toEqual(["ops@x.test", "founder@x.test"]);
    expect(mails[0].subject).toBe("New event to approve: Alert Draft Night");
    expect(mails[0].text).toContain(`/admin/listings?tab=review&id=${draft.id}`);
    expect(mails[0].text).toContain(ctx.host.brandName);

    await saveListing(ctx, input("Alert Draft Night, tweaked"), true, draft.id);
    expect(await drain()).toEqual([]);

    const priv = await saveListing(ctx, input("Alert Private Night", { visibility: "private" }), true);
    expect(priv.status).toBe("live");
    expect(await drain()).toEqual([]);
  });

  it("a rejected event alerts again when resubmitted, and a material edit to a live one alerts once", async () => {
    const ctx = await ctxFor("u_venue");
    const { id } = await saveListing(ctx, input("Alert Second Look"), true);
    await decideListing(id, "reject", "Add a photo");
    await drain();

    await saveListing(ctx, input("Alert Second Look"), true, id);
    expect((await drain()).filter((m) => m.to === "ops@x.test").map((m) => m.subject)).toEqual(["New event to approve: Alert Second Look"]);

    await decideListing(id, "approve");
    await drain();
    const sessions = await repo.listings.sessions([id]);
    const tickets = await repo.listings.ticketTypes([id]);
    const edit = (title: string) => {
      const e = input(title);
      e.sessions[0].id = sessions[0].id;
      e.tickets[0].id = tickets[0].id;
      return e;
    };
    expect(await saveListing(ctx, edit("Alert Second Look, renamed"), true, id)).toMatchObject({ pendingReview: true });
    expect((await drain()).filter((m) => m.to === "ops@x.test").map((m) => m.subject)).toEqual(["Edit to approve: Alert Second Look, renamed"]);
    await saveListing(ctx, edit("Alert Second Look, renamed again"), true, id);
    expect(await drain()).toEqual([]);
  });

  it("a failing email provider never fails the host's save", async () => {
    failSends = true;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = await ctxFor("u_venue");
    expect((await saveListing(ctx, input("Alert Provider Down"), true)).status).toBe("review");
    await flushReviewEmails();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it("falls back to the contact inbox and escapes what the host typed", () => {
    vi.stubEnv("ADMIN_ALERT_EMAIL_TO", "");
    vi.stubEnv("CONTACT_EMAIL_TO", "team@x.test");
    expect(adminAlertInbox()).toEqual(["team@x.test"]);
    const mail = renderReviewAlert({ id: "l_1", reason: "new", kind: "event", title: "Jazz <Night>\n& friends", hostName: "A&B", city: "Nagpur" });
    expect(mail.subject).toBe("New event to approve: Jazz <Night> & friends");
    expect(mail.html).toContain("Jazz &lt;Night&gt; &amp; friends");
    expect(mail.html).not.toContain("<Night>");
  });
});

describe("emails to hosts when a superadmin decides", () => {
  it("approval tells the host it is live with the page link and next steps; rejection carries the note and the edit link", async () => {
    const ctx = await ctxFor("u_venue");
    const { id } = await saveListing(ctx, input("Decision Night"), true);
    await drain();

    await decideListing(id, "reject", "Please add a <cover> photo");
    let [mail] = await drain();
    expect(mail).toMatchObject({ to: "host@x.test", subject: "Decision Night needs changes before it can go live" });
    expect(mail.text).toContain("Please add a <cover> photo");
    expect(mail.text).toContain(`/host/listings/${urlId(id)}/edit`);

    await saveListing(ctx, input("Decision Night"), true, id);
    await drain();
    await decideListing(id, "approve");
    [mail] = await drain();
    const slug = (await repo.listings.byId(id))!.slug;
    expect(mail).toMatchObject({ to: "host@x.test", subject: expect.stringMatching(/^Decision Night is live on /) });
    expect(mail.text).toContain(`/mumbai/e/${slug}`);
    expect(mail.text).toContain("What to do next");
    expect(mail.text).toContain("/host/checkin");
  });

  it("decisions on an edit to a live event are emailed too", async () => {
    const ctx = await ctxFor("u_venue");
    const { id } = await saveListing(ctx, input("Edit Decision Night"), true);
    await decideListing(id, "approve");
    const sessions = await repo.listings.sessions([id]);
    const tickets = await repo.listings.ticketTypes([id]);
    const edit = (title: string) => {
      const e = input(title);
      e.sessions[0].id = sessions[0].id;
      e.tickets[0].id = tickets[0].id;
      return e;
    };
    await saveListing(ctx, edit("Edit Decision Night II"), true, id);
    await drain();
    await decideListing(id, "reject", "Keep the old name", { revision: true });
    expect((await drain()).map((m) => [m.to, m.subject])).toEqual([["host@x.test", "Your changes to Edit Decision Night weren't approved"]]);

    await saveListing(ctx, edit("Edit Decision Night III"), true, id);
    await drain();
    await decideListing(id, "approve", undefined, { revision: true });
    expect((await drain()).map((m) => [m.to, m.subject])).toEqual([["host@x.test", "Your changes to Edit Decision Night III are live"]]);
  });

  it("a host without an email on file gets nothing, and the decision still goes through", async () => {
    await repo.hosts.update(HOST, { email: null });
    const ctx = await ctxFor("u_venue");
    const { id } = await saveListing(ctx, input("No Email Night"), true);
    await drain();
    await decideListing(id, "approve");
    expect(await drain()).toEqual([]);
    expect((await repo.listings.byId(id))!.status).toBe("live");
  });

  it("host applications: approval, changes and rejection each email the applicant", async () => {
    await repo.hosts.update(HOST, { status: "pending" });
    await decideHost(HOST, "changes", "Upload a clearer PAN");
    let [mail] = await drain();
    expect(mail.to).toBe("host@x.test");
    expect(mail.subject).toContain("we need a few changes");
    expect(mail.text).toContain("Upload a clearer PAN");
    expect(mail.text).toContain("/host/apply");

    await decideHost(HOST, "approved");
    [mail] = await drain();
    expect(mail.subject).toContain("is approved on");
    expect(mail.text).toContain("/host/listings/new");
  });

  it("renders every variant with escaped HTML", () => {
    for (const decision of ["approved", "rejected"] as const)
      for (const edit of [true, false]) {
        const m = renderListingDecision({ id: "l_1", kind: "venue", title: "Court <1>", decision, edit, note: "<b>x</b>", publicPath: decision === "approved" ? "/nagpur/v/court-1" : null });
        expect(m.html).toContain("Court &lt;1&gt;");
        expect(m.html).not.toContain("<b>x</b>");
      }
    for (const decision of ["approved", "changes", "rejected"] as const) expect(renderHostDecision({ brandName: "A<B", decision, note: "n", upgrade: true }).html).toContain("A&lt;B");
  });
});
