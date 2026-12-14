import "server-only";
import { randomUUID } from "node:crypto";
import type { ContactInput } from "@/contracts";
import { COMPANY, SITE_NAME } from "@/lib/utils";
import { deliverEmail, escapeHtml } from "@/lib/providers/email";
import { rateLimit } from "./rate-limit";
import { ServiceError } from "./errors";

/** Where contact-form messages go. CONTACT_EMAIL_TO overrides it. */
export const contactInbox = () => process.env.CONTACT_EMAIL_TO || "legendarygrowthsolutions@gmail.com";

/**
 * Emails a contact-form message to the team inbox, with Reply-To set to the sender so a reply goes
 * straight back to them. Limited to 5 messages an hour per address. Nothing is stored or logged.
 */
export async function sendContactMessage(input: ContactInput, ip: string) {
  await rateLimit(`contact:${ip}`, 5, 60 * 60 * 1000, "You've sent a few messages already. Please try again in a while.");
  if (input.company) return; // honeypot filled: a bot. Look successful, send nothing.

  const name = input.name.replace(/[\r\n]+/g, " ");
  const text = `${input.message}\n\n— ${name} <${input.email}>\nSent from the ${SITE_NAME} contact form.`;
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;">
<p style="margin:0 0 12px;"><b>${escapeHtml(name)}</b> &lt;<a href="mailto:${escapeHtml(input.email)}">${escapeHtml(input.email)}</a>&gt;</p>
<p style="margin:0 0 16px;white-space:pre-wrap;">${escapeHtml(input.message)}</p>
<p style="margin:0;font-size:12px;color:#777;">Sent from the ${escapeHtml(SITE_NAME)} contact form. Reply to answer them directly.</p>
</div>`;

  const fail = () => new ServiceError(503, "contact_failed", `We couldn't send that just now. Please try again, or write to ${COMPANY.email}.`);
  try {
    const d = await deliverEmail(contactInbox(), { subject: `Contact form: ${name}`.slice(0, 150), html, text, replyTo: input.email }, randomUUID());
    if (d.status !== "sent") {
      console.error(`[contact] not sent: ${d.reason}`);
      throw fail();
    }
  } catch (e) {
    if (e instanceof ServiceError && e.code === "contact_failed") throw e;
    console.error(`[contact] ${(e as Error).message}`);
    throw fail();
  }
}
