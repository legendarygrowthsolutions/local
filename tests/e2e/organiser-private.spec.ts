
import { expect, test } from "@playwright/test";
import { login, uniquePhone } from "./helpers";

const tokenIn = (s: string) => s.match(/\/x\/([A-Za-z0-9_-]{16,})/)?.[1] ?? null;

test.describe("organiser private events", () => {
  test.skip(({ isMobile }) => isMobile, "Organiser console flows run on desktop; mobile layout is covered by the a11y suite");

  test("self-serve organiser makes a private free event; a logged-out guest opens it by link and RSVPs", async ({ page, browser }, testInfo) => {
    test.setTimeout(180_000);
    const organiserPhone = uniquePhone();
    const guestPhone = `8${organiserPhone.slice(1)}`;
    const title = `Private supper ${Date.now().toString(36)}`;
    const cont = () => page.getByRole("button", { name: /continue/i }).last().click();

    // 1. Organiser: OTP login, then self-serve start lands on the console
    await login(page, organiserPhone);
    await page.request.patch("/api/me", { data: { name: "Asha Organiser", gender: "female", dob: "1993-05-05", interests: [] } });
    await page.goto("/organiser/start");
    await page.getByPlaceholder("e.g. Sunday Sketch Club").fill("Asha's Supper Club");
    await page.getByRole("button", { name: "Start organising" }).click();
    await expect(page).toHaveURL(/\/host\/?$/);

    // 2. Private free event through the wizard
    await page.goto("/host/listings/new");
    await page.getByPlaceholder("e.g. Priya's 30th").fill(title);
    await page.locator('input[maxlength="140"]').fill("A quiet supper for people we invite");
    await page.locator("textarea").first().fill("Dinner at ours, dress casual. Shoes off at the door.");
    // Walk the steps by what is on screen, not by a fixed count: Basics, Booking setup, Location & media, Pricing, Policies & form, Review & submit
    const create = page.getByRole("button", { name: "Create event" });
    const place = page.getByPlaceholder("e.g. Our place, Terrace Cafe");
    const freeRsvp = page.getByRole("radio", { name: /Free RSVP/ });
    for (let i = 0; i < 8 && !(await create.isVisible()); i++) {
      if (await place.isVisible()) await place.fill("Our place", { timeout: 5_000 }).catch(() => undefined); // optional field: a step change may detach it
      const rsvpReady = await freeRsvp.isVisible().catch(() => false);
      if (rsvpReady && (await freeRsvp.getAttribute("aria-checked", { timeout: 5_000 }).catch(() => null)) !== "true") await freeRsvp.click({ timeout: 20_000 }).catch(() => undefined);
      await cont();
      await page.waitForTimeout(250); // the step transition is animated
    }
    await page.getByRole("button", { name: "Create event" }).click();
    await page.waitForURL(/\/host\/listings/);

    let id = "";
    await expect
      .poll(
        async () => {
          let items: { id: string; title: string }[];
          try {
            const res = await page.request.get("/api/host/listings");
            ({ items } = (await res.json()) as { items: { id: string; title: string }[] });
          } catch (err) {
            if (/ECONNRESET|ECONNREFUSED|socket hang up/i.test(String((err as Error).message))) return "";
            throw err;
          }
          id = items.find((x) => x.title === title)?.id ?? "";
          return id;
        },
        { timeout: 30_000, intervals: [500, 1000, 2000] },
      )
      .not.toBe("");

    // 3. Share panel on the edit page: URL, QR code, Regenerate
    await page.goto(`/host/listings/${id}/edit`);
    await expect(page.getByRole("heading", { name: "Share link" })).toBeVisible();
    const shareLine = page.getByText(/\/x\/[A-Za-z0-9_-]{16,}/);
    await expect(shareLine).toBeVisible();
    const oldToken = tokenIn(await shareLine.innerText())!;
    expect(oldToken.length).toBeGreaterThanOrEqual(22);
    await expect(page.locator("section").filter({ hasText: "Share link" }).locator("svg").first()).toBeVisible();

    await page.getByRole("button", { name: "Regenerate link" }).click();
    await expect.poll(async () => tokenIn(await shareLine.innerText())).not.toBe(oldToken);
    const newToken = tokenIn(await shareLine.innerText())!;

    // 4. Logged-out guest: old link is dead, new link is noindex, bad token 404s
    const guest = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    const g = await guest.newPage();
    try {
      expect((await guest.request.get(`/x/${oldToken}`)).status()).toBe(404);
      expect((await guest.request.get("/x/badtoken")).status()).toBe(404);

      await g.goto(`/x/${newToken}`);
      await expect(g.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(g.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

      // 5. Not on the Nagpur home (checked once the page has settled)
      await g.goto("/nagpur");
      await g.waitForLoadState("networkidle");
      await expect(g.getByText(title)).toHaveCount(0);

      // 6. Guest signs in, books through the link to confirmation
      await login(g, guestPhone);
      await g.request.patch("/api/me", { data: { name: "Guest Tester", gender: "na", dob: "1994-05-05" } });
      await g.goto(`/x/${newToken}`);
      await g.getByRole("link", { name: "Book" }).click();
      await expect(g).toHaveURL(/\/book\/e\//);
      await g.getByRole("button", { name: /^continue$/i }).last().click();
      await g.getByRole("button", { name: /confirm rsvp/i }).last().click({ timeout: 20_000 }).catch(async (err) => {
        await testInfo.attach("guest-aria", { body: await g.locator("body").ariaSnapshot(), contentType: "text/plain" });
        throw err;
      });
      await expect(g.getByRole("heading", { name: /You.re in!|Request sent[.!]/ })).toBeVisible();

      // 7. Prod re-probe: the guest's booking links to the private page, which opens for them
      await g.goto("/me/bookings");
      await g.locator('a[href^="/me/bookings/"]').first().click();
      const viewLink = g.getByRole("link", { name: /View event page/ });
      await expect(viewLink).toBeVisible();
      const href = (await viewLink.getAttribute("href")) ?? "";
      expect(href.startsWith("/x/")).toBe(true);
      const opened = await g.goto(href);
      expect(opened?.status()).toBe(200);
      await expect(g.getByRole("heading", { level: 1, name: title })).toBeVisible();
      expect((await g.request.get(`${href}x`)).status()).toBe(404);
    } finally {
      await guest.close();
    }
  });
});
