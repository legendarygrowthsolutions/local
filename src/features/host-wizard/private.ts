import type { EventListingInput, ListingInput, TicketInput } from "@/contracts";
import { addDays, todayIST } from "@/lib/time";
import type { StepId } from "./types";

export const PRIVATE_CATEGORY_ID = "cat_private-event";
export const PRIVATE_FREE_TEMPLATE = "tpl_private_free";
export const PRIVATE_PAID_TEMPLATE = "tpl_private_ticketed";

export const PRIVATE_HEADING: Partial<Record<StepId, { title: string; sub: string }>> = {
  basics: { title: "What is it?", sub: "Only the people you invite can open this page." },
  setup: { title: "When is it?", sub: "One date and time." },
  location: { title: "Where is it?", sub: "Optional. Skip it if you'll share the place another way." },
  tickets: { title: "Tickets", sub: "Guests pay when they book." },
  policies: { title: "Questions & notes", sub: "Ask guests what you need and add anything they should know." },
};

export function isPrivateInput(input: ListingInput): boolean {
  return input.kind === "event" && input.visibility === "private";
}

const DEFAULT_PAID_TICKET: TicketInput = { name: "General", description: "", price: 300, qty: 50, perOrderMax: 6, isPass: false, sessionIndex: null };

/** Free RSVP or paid tickets: sets the template and the ticket list together. */
export function withPrivatePricing(v: EventListingInput, paid: boolean): Partial<EventListingInput> {
  if (!paid) return { templateId: PRIVATE_FREE_TEMPLATE, tickets: [] };
  return { templateId: PRIVATE_PAID_TEMPLATE, tickets: v.tickets.length ? v.tickets : [DEFAULT_PAID_TICKET] };
}

/** Organiser default: a private event, free RSVP, one date a week out. */
export function newPrivateEvent(): EventListingInput {
  return {
    kind: "event",
    title: "",
    categoryId: PRIVATE_CATEGORY_ID,
    subcategoryId: null,
    summary: "",
    description: "",
    ageLimit: "All ages",
    languages: ["English"],
    areaId: null,
    venueName: null,
    address: null,
    visibility: "private",
    media: [],
    templateId: PRIVATE_FREE_TEMPLATE,
    sessions: [{ date: addDays(todayIST(), 7), startMins: 19 * 60, endMins: 21 * 60, capacity: 50, label: "" }],
    tickets: [],
    thingsToKnow: [],
    formFields: [],
    externalUrl: null,
  };
}
