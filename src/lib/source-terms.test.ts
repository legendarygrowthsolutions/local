import { describe, expect, it } from "vitest";
import { isFromElsewhere, sourcePolicy, sourceRefundLines, venueTba } from "./source-terms";

describe("source terms", () => {
  it("knows events shown from other platforms", () => {
    expect(isFromElsewhere({ id: "l_imp1_abc" })).toBe(true);
    expect(isFromElsewhere({ id: "l_ngp_58216b10" })).toBe(true);
    expect(isFromElsewhere({ id: "l-mumbai-11" })).toBe(false);
    expect(isFromElsewhere(null)).toBe(false);
  });

  it("quotes the source's refund lines without the FAQ yes/no", () => {
    const ttk = ["No, parking will not be available at the venue.", "No, tickets for this event are non-refundable.", "Yes, re-entry is allowed."];
    expect(sourceRefundLines(ttk)).toEqual(["Tickets for this event are non-refundable."]);
    expect(sourcePolicy(ttk)).toBe("Tickets for this event are non-refundable.");
  });

  it("falls back to the organiser's terms when the source says nothing", () => {
    expect(sourcePolicy(["Carry an ID."])).toBe("Cancellations and refunds follow the organiser's terms for this event.");
  });

  it("spots a venue that isn't announced", () => {
    expect(venueTba("Venue to be announced")).toBe(true);
    expect(venueTba("TBA")).toBe(true);
    expect(venueTba("Suresh Bhat Auditorium")).toBe(false);
  });
});
