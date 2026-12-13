import { sportsBookedElsewhere } from "../../src/lib/sports-booking";
import { expect, test } from "@playwright/test";
import { listingFor, login, nagpur, showCity, uniquePhone } from "./helpers";

test.describe("user golden paths", () => {
  test("new user books tickets: login at checkout → profile → review → failed then successful payment → ticket", async ({ page }) => {
    const event = nagpur.listing("tpl_ticket_single");
    await page.goto(`/nagpur/e/${event.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: event.title })).toBeVisible();
    await page.getByRole("link", { name: /book tickets/i }).last().click();
    await expect(page).toHaveURL(/\/book\/e\//);

    // Pick the first available tier, twice
    const add = page.getByRole("button", { name: /^Add (?!one)/ }).first();
    await add.click();
    await page.getByRole("button", { name: /^Add one/ }).first().click();
    await page.getByRole("button", { name: /^continue$/i }).last().click();

    // Nobody is asked to sign in yet: who the tickets are for comes first, on its own screen when the
    // host asks required questions, otherwise on review.
    await expect(page).toHaveURL(/step=(details|review)/);
    await expect(page).not.toHaveURL(/\/login/);
    if (page.url().includes("step=details")) {
      await page.getByLabel("Full name").fill("Playwright Tester");
      await page.getByLabel("Mobile number").fill(uniquePhone());
      await page.getByRole("button", { name: /^continue$/i }).last().click();
      await expect(page).toHaveURL(/step=review/);
    } else {
      await page.getByLabel("Name", { exact: true }).fill("Playwright Tester");
      await page.getByLabel("Phone", { exact: true }).fill(uniquePhone());
    }

    // Sign-in is the last step: a code to that number, entered in a sheet over the booking.
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/auth/otp/send"));
    await page.getByRole("button", { name: "Verify number to continue" }).last().click();
    const { devCode } = (await (await sent).json()) as { devCode: string };
    // A wrong code shows the error state; then the development-mode code button signs in.
    await page.getByLabel("Digit 1").fill(devCode === "000000" ? "111111" : "000000");
    await expect(page.getByText("That code didn't match")).toBeVisible();
    await page.getByRole("button", { name: /^Use code/ }).click();

    // Still on the booking (no login page, no profile set-up), now with the seats held.
    await expect(page).toHaveURL(/step=review/);
    await expect(page.getByRole("timer", { name: /Spot held for/ }).first()).toBeVisible();
    await expect(page.getByText("Convenience fee")).toBeVisible();

    // Coupon
    await page.getByPlaceholder(/coupon code/i).fill("LOCAL10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(/LOCAL10.*applied/)).toBeVisible();

    await page.getByRole("button", { name: /^Proceed to pay ₹/ }).last().click();
    await expect(page).toHaveURL(/\/book\/pay\//);
    await page.getByRole("button", { name: "Simulate failure" }).click();
    await expect(page.getByText("Payment failed")).toBeVisible();
    await page.getByRole("button", { name: /^Pay ₹/ }).click();

    await expect(page).toHaveURL(/\/book\/done\//);
    await expect(page.getByRole("heading", { name: /You.re in!/ })).toBeVisible();
    await expect(page.getByLabel(/QR code for booking/)).toBeVisible();

    await page.goto("/me/bookings");
    await expect(page.getByText(event.title)).toBeVisible();
  });

  test("demo user books a court slot and cancels it for a refund", async ({ page }) => {
    // Courts are booked on KheloMore for now, so /book/v leaves the site. Runs again when SPORTS_BOOKING is "here".
    test.skip(sportsBookedElsewhere(), "court booking is sent to KheloMore");
    await login(page, "9876543210");
    const venue = nagpur.venues[0];
    await page.goto(`/book/v/${venue.id}`);
    // Tomorrow has a full day of future slots
    await page.getByRole("radio").nth(1).click();
    const slot = page.getByRole("button", { name: /^\d+:\d\d (AM|PM) to .*₹/, disabled: false }).first();
    const label = (await slot.getAttribute("aria-label"))!;
    await slot.click();
    // "Any available" pins a court; the chosen slot stays selected on that court's grid.
    await expect(page.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /^continue$/i }).last().click();
    await expect(page.getByRole("timer", { name: /Spot held for/ }).first()).toBeVisible();
    await page.getByRole("button", { name: /^Proceed to pay ₹/ }).last().click();
    await page.getByRole("button", { name: /^Pay ₹/ }).click();
    await expect(page.getByRole("heading", { name: /You.re in!/ })).toBeVisible();

    await page.getByRole("link", { name: "View my bookings" }).click();
    await page.getByRole("link", { name: new RegExp(venue.name.split(" ")[0]) }).first().click();
    await page.getByRole("button", { name: "Cancel booking" }).click();
    await page.getByRole("button", { name: "Yes, cancel" }).click();
    await expect(page.getByText(/refund on its way/i)).toBeVisible();
    await expect(page.getByText("Refunded").first()).toBeVisible();
  });

  test("free RSVP confirms without payment, once per person", async ({ page }) => {
    // No free RSVPs among Nagpur's imported listings; use a demo one in Mumbai, switched on for the test.
    await showCity(page, "mumbai", true);
    try {
      await login(page, uniquePhone());
      await page.request.patch("/api/me", { data: { name: "RSVP Tester", gender: "na", dob: "1994-05-05" } });
      const rsvp = listingFor("tpl_rsvp", "c_mumbai");
      const book = async () => {
        await page.goto(`/book/e/${rsvp.id}`);
        await page.getByRole("button", { name: /^continue$/i }).last().click();
        await page.getByRole("button", { name: /confirm rsvp/i }).last().click();
      };
      await book();
      await expect(page.getByRole("heading", { name: /You.re in!|Request sent[.!]/ })).toBeVisible();
      // A second free place for the same date is refused.
      await book();
      await expect(page.getByText("You already have a place for this date")).toBeVisible();
    } finally {
      await showCity(page, "mumbai", false);
    }
  });

});
