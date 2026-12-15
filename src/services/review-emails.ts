import "server-only";
import { randomUUID } from "node:crypto";
import { COMPANY, SITE_NAME, SITE_URL } from "@/lib/utils";
import { deliverEmail, escapeHtml } from "@/lib/providers/email";
import { contactInbox } from "./contact";
import { urlId } from "@/lib/url-id";

/**
 * Emails around moderation, in both directions:
 *  - to the team when something lands in the superadmin review queue, so it is approved sooner than
 *    the badge in /admin alone would get it noticed;
 *      ADMIN_ALERT_EMAIL_TO   comma-separated addresses. Defaults to the contact-form inbox.
 *  - to the host when a superadmin decides (their application, a listing, or an edit to a live
 *    listing), with what to do next. Sent to the email on the host's profile; a host without one
 *    gets nothing.
 * Sent after the write has gone through and never thrown into it: a failed send is only logged.
 */

// ---------------------------------------------------------------------------
// To the team: something is waiting for review
// ---------------------------------------------------------------------------

export const adminAlertInbox = () => {
  const list = (process.env.ADMIN_ALERT_EMAIL_TO ?? "").split(",").map((a) => a.trim()).filter((a) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a));
  return list.length ? list : [contactInbox()];
};

export interface ReviewAlert {
  /** The listing or venue id: the email opens it in the review queue. */
  id: string;
  /** A listing or venue sent for review for the first time (or again after a rejection), or an edit to a live one. */
  reason: "new" | "edit";
  kind: "event" | "venue";
  title: string;
  hostName: string;
  city?: string | null;
  submittedBy?: string | null;
}

/** Where a superadmin approves it: the review queue, opened on this item. */
export const reviewUrl = (id: string) => `${SITE_URL}/admin/listings?tab=review&id=${encodeURIComponent(id)}`;

export function renderReviewAlert(a: ReviewAlert) {
  const title = oneLine(a.title);
  const host = oneLine(a.hostName);
  const what = a.kind === "venue" ? "venue" : "event";
  const subject = (a.reason === "new" ? `New ${what} to approve: ${title}` : `Edit to approve: ${title}`).slice(0, 150);
  const lead = a.reason === "new" ? `${host} sent a new ${what} for review.` : `${host} changed a live ${what}. The current version stays live until you decide.`;
  const rows: [string, string | null | undefined][] = [
    [a.kind === "venue" ? "Venue" : "Event", title],
    ["Host", host],
    ["City", a.city],
    ["Sent by", a.submittedBy ? oneLine(a.submittedBy) : null],
  ];
  const shown = rows.filter((r): r is [string, string] => !!r[1]);
  const url = reviewUrl(a.id);
  const text = `${lead}\n\n${shown.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nReview it: ${url}`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;">
<p style="margin:0 0 14px;">${escapeHtml(lead)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">${shown
    .map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#777;vertical-align:top;">${escapeHtml(k)}</td><td style="padding:3px 0;font-weight:600;">${escapeHtml(v)}</td></tr>`)
    .join("")}</table>
<p style="margin:0 0 16px;"><a href="${escapeHtml(url)}" style="display:inline-block;background:#FF6B00;color:#470937;font-weight:700;text-decoration:none;padding:11px 18px;border-radius:10px;">Review it now</a></p>
<p style="margin:0;font-size:12px;color:#777;">${escapeHtml(SITE_NAME)} superadmin alert. Change who gets these with ADMIN_ALERT_EMAIL_TO.</p>
</div>`;
  return { subject, html, text };
}

// ---------------------------------------------------------------------------
// To the host: the decision and what to do next
// ---------------------------------------------------------------------------

interface HostMail {
  subject: string;
  lead: string;
  /** The superadmin's note, shown as a quote. */
  note?: string | null;
  steps: string[];
  cta: { label: string; url: string };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const isEmail = (e: string | null | undefined): e is string => !!e && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function renderHostMail(m: HostMail) {
  const note = m.note?.trim();
  const text = [m.lead, note ? `Note from the ${SITE_NAME} team:\n${note}` : "", m.steps.length ? `What to do next:\n${m.steps.map((s) => `- ${s}`).join("\n")}` : "", `${m.cta.label}: ${m.cta.url}`, `Questions? Write to ${COMPANY.email}`]
    .filter(Boolean)
    .join("\n\n");
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:520px;">
<p style="margin:0 0 14px;">${escapeHtml(m.lead)}</p>
${note ? `<p style="margin:0 0 6px;color:#777;font-size:13px;">Note from the ${escapeHtml(SITE_NAME)} team</p><p style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #FF6B00;background:#FFF7EB;white-space:pre-wrap;">${escapeHtml(note)}</p>` : ""}
${m.steps.length ? `<p style="margin:0 0 6px;font-weight:600;">What to do next</p><ul style="margin:0 0 18px;padding-left:20px;">${m.steps.map((s) => `<li style="margin:0 0 4px;">${escapeHtml(s)}</li>`).join("")}</ul>` : ""}
<p style="margin:0 0 16px;"><a href="${escapeHtml(m.cta.url)}" style="display:inline-block;background:#FF6B00;color:#470937;font-weight:700;text-decoration:none;padding:11px 18px;border-radius:10px;">${escapeHtml(m.cta.label)}</a></p>
<p style="margin:0;font-size:12px;color:#777;">Questions? Write to <a href="mailto:${escapeHtml(COMPANY.email)}" style="color:#777;">${escapeHtml(COMPANY.email)}</a>.</p>
</div>`;
  return { subject: oneLine(m.subject).slice(0, 150), html, text };
}

export interface ListingDecision {
  id: string;
  kind: "event" | "venue";
  title: string;
  decision: "approved" | "rejected";
  /** True when the decision is about an edit to a listing that is already live. */
  edit: boolean;
  note?: string | null;
  /** Path of the public (or private share) page, when it is live. */
  publicPath?: string | null;
  /** Whether it takes money, so the payouts step is worth mentioning. */
  paid?: boolean;
}

export function renderListingDecision(d: ListingDecision) {
  const title = oneLine(d.title);
  const what = d.kind === "venue" ? "venue" : "event";
  // The per-listing workspace is for events; venues are managed from the listings table.
  const manage = d.kind === "venue" ? `${SITE_URL}/host/listings` : `${SITE_URL}/host/listings/${urlId(d.id)}`;
  const edit = `${SITE_URL}/host/listings/${urlId(d.id)}/edit`;
  const page = d.publicPath ? `${SITE_URL}${d.publicPath}` : null;
  if (d.decision === "approved" && !d.edit)
    return renderHostMail({
      subject: `${title} is live on ${SITE_NAME}`,
      lead: `Good news: your ${what} "${title}" is approved and live. People can find and book it now.`,
      note: d.note,
      steps: [
        ...(page ? [`Share your page: ${page}`] : []),
        `Watch bookings come in under Bookings in your host console.`,
        d.kind === "venue" ? `Block out times you can't offer under Slots.` : `On the day, scan tickets at the door from Check-in (${SITE_URL}/host/checkin).`,
        ...(d.paid ? [`Check your bank details under Payouts so your earnings reach you.`] : []),
        `Need to change something? Dates, capacity and things to know update straight away. Changes to the title, photos, place or prices are reviewed first, and your page stays live meanwhile.`,
      ],
      cta: page ? { label: `See your ${what} page`, url: page } : { label: `Manage your ${what}`, url: manage },
    });
  if (d.decision === "approved")
    return renderHostMail({
      subject: `Your changes to ${title} are live`,
      lead: `Your changes to "${title}" are approved and now showing on your page.`,
      note: d.note,
      steps: [...(page ? [`Check how it looks: ${page}`] : []), `If you share the ${what} elsewhere, update the details there too.`],
      cta: page ? { label: `See your ${what} page`, url: page } : { label: `Manage your ${what}`, url: manage },
    });
  if (!d.edit)
    return renderHostMail({
      subject: `${title} needs changes before it can go live`,
      lead: `We reviewed your ${what} "${title}" and it can't go live just yet.`,
      note: d.note,
      steps: [`Open the ${what} in your host console and fix what the note mentions.`, `Send it for review again. We'll take another look as soon as it comes in.`],
      cta: { label: `Edit your ${what}`, url: edit },
    });
  return renderHostMail({
    subject: `Your changes to ${title} weren't approved`,
    lead: `We reviewed your changes to "${title}" and couldn't approve them. Your ${what} stays live as it was.`,
    note: d.note,
    steps: [`Edit the ${what} again with the note in mind and save. The new changes come back to us for review.`],
    cta: { label: `Edit your ${what}`, url: edit },
  });
}

export interface HostDecision {
  brandName: string;
  decision: "approved" | "changes" | "rejected";
  note?: string | null;
  /** Approved, but PAN / bank documents still need verifying before paid listings. */
  kycPending?: boolean;
  /** A private-events organiser asking to list publicly, rather than a new application. */
  upgrade?: boolean;
}

export function renderHostDecision(d: HostDecision) {
  const brand = oneLine(d.brandName);
  if (d.decision === "approved")
    return renderHostMail({
      subject: d.upgrade ? `${brand} can now list publicly on ${SITE_NAME}` : `${brand} is approved on ${SITE_NAME}`,
      lead: d.upgrade ? `${brand} is approved to list publicly on ${SITE_NAME}.` : `Welcome aboard: ${brand} is approved as a host on ${SITE_NAME}.`,
      note: d.note,
      steps: [
        d.upgrade ? `Create a public listing, or open one of your private events and switch it to public.` : `Create your first listing from your host console. It takes a few minutes.`,
        `Send it for review. We check every public listing before it goes live and email you the result here.`,
        d.kycPending ? `We're still verifying your PAN and bank details. Free listings don't need that; paid ones can go live once it's done.` : `Add your team under Team so they can manage bookings and check guests in.`,
      ],
      cta: d.upgrade ? { label: "Open your listings", url: `${SITE_URL}/host/listings` } : { label: "Create a listing", url: `${SITE_URL}/host/listings/new` },
    });
  if (d.decision === "changes")
    return renderHostMail({
      subject: `${brand}: we need a few changes to your application`,
      lead: `Thanks for applying to host on ${SITE_NAME}. We need a few changes before we can approve ${brand}.`,
      note: d.note,
      steps: [`Update your application with what the note asks for and submit it again.`],
      cta: d.upgrade ? { label: "Open your host console", url: `${SITE_URL}/host` } : { label: "Update your application", url: `${SITE_URL}/host/apply` },
    });
  return renderHostMail({
    subject: `About your ${SITE_NAME} host application`,
    lead: d.upgrade ? `We couldn't approve ${brand} to list publicly on ${SITE_NAME} this time. Your private events keep working as before.` : `Thanks for applying to host on ${SITE_NAME}. We couldn't approve ${brand} this time.`,
    note: d.note,
    steps: [`If you think we've missed something, reply to this email and tell us.`],
    cta: { label: `Go to ${SITE_NAME}`, url: SITE_URL },
  });
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** Pending sends, so tests (and graceful shutdown) can wait for them. */
const pending = new Set<Promise<unknown>>();
export function flushReviewEmails() {
  return Promise.allSettled([...pending]);
}

/** Fire and forget. The mail is already rendered, so nothing is read after the request ends. */
function queue(tag: string, recipients: string[], mail: { subject: string; html: string; text: string }) {
  const batch = randomUUID();
  // One at a time: a handful of addresses at most, and it stays under the provider's per-second limit.
  const p = (async () => {
    for (const [i, to] of recipients.entries()) {
      try {
        const d = await deliverEmail(to, mail, `${batch}:${i}`);
        if (d.status !== "sent") console.error(`[${tag}] not sent: ${d.reason}`);
      } catch (e) {
        console.error(`[${tag}] ${(e as Error).message}`);
      }
    }
  })();
  pending.add(p);
  void p.finally(() => pending.delete(p));
  return p;
}

export const queueReviewAlert = (a: ReviewAlert) => queue("admin-alert", adminAlertInbox(), renderReviewAlert(a));

/** `to` is the email on the host's profile; without a valid one nothing is sent. */
export const queueListingDecision = (to: string | null | undefined, d: ListingDecision) => (isEmail(to) ? queue("host-decision", [to], renderListingDecision(d)) : Promise.resolve());
export const queueHostDecision = (to: string | null | undefined, d: HostDecision) => (isEmail(to) ? queue("host-decision", [to], renderHostDecision(d)) : Promise.resolve());
