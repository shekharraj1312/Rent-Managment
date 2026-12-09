import { expect, test, type Page } from "@playwright/test";
import { clearRateLimits, onboardLandlord, randomMobile, signInWithOtp, spaced } from "./helpers";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

test.beforeEach(async () => {
  await clearRateLimits();
});

async function startTenancy(page: Page, unitName: string, renterName: string, mobile: string) {
  await page.goto("/properties");
  await page.getByRole("link", { name: /Shanti Niwas/ }).first().click();
  await page.getByRole("link", { name: "Add unit" }).first().click();
  await page.getByLabel("Unit name or number").fill(unitName);
  await page.getByLabel("Expected monthly rent (₹, optional)").fill("5000");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("heading", { name: unitName })).toBeVisible();
  await page.getByRole("link", { name: "Start tenancy" }).click();
  await page.getByLabel("Full name").fill(renterName);
  await page.getByLabel("Mobile number").fill(spaced(mobile));
  await page.getByLabel("Start date").fill(`${todayIST().slice(0, 8)}01`);
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page.getByRole("heading", { name: renterName })).toBeVisible();
}

/**
 * M5 exit criterion: landlord + renter journeys on a mobile viewport, and a
 * renter sees only their own tenancy.
 */
test("landlord invites a renter, the renter claims with OTP, sees only their own rent, and a repair request goes round trip", async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  // ---- Landlord ----
  await onboardLandlord(page, "Portal Rentals");
  await page.goto("/properties/new");
  await page.getByLabel("Property name").fill("Shanti Niwas");
  await page.getByLabel("House / building and street").fill("Lalbagh");
  await page.getByLabel("PIN code").fill("846004");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("heading", { name: "Shanti Niwas" })).toBeVisible();

  const renterMobile = randomMobile();
  await startTenancy(page, "Room 1", "Meena Kumari", renterMobile);
  await startTenancy(page, "Room 2", "Suresh Yadav", randomMobile());
  // The neighbour's invoice, which Meena must not be able to open.
  await page.goto("/invoices?view=all");
  await page.getByRole("link", { name: /Suresh Yadav · INV\// }).click();
  const neighbourInvoiceId = page.url().split("/invoices/")[1]!;

  // Record a payment for Meena so she has a receipt.
  await page.goto("/invoices?view=all");
  await page.getByRole("link", { name: /Meena Kumari · INV\// }).click();
  await page.getByRole("link", { name: "Record payment" }).click();
  await page.getByLabel("Amount received (₹)").fill("2000");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("heading", { name: /Receipt RCPT\// })).toBeVisible();
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/91\d{10}\?text=/);

  // Invite Meena to the portal from her renter page.
  await page.goto("/renters");
  await page.getByRole("link", { name: /Meena Kumari/ }).click();
  await page.getByRole("button", { name: "Invite to portal" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  expect(link).toMatch(/\/claim\/[A-Za-z0-9_-]{20,}$/);
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /wa\.me\/91/);

  // ---- Renter (separate phone) ----
  const renterCtx = await browser.newContext({ ...testInfo.project.use });
  const renter = await renterCtx.newPage();
  await renter.goto(new URL(link).pathname);
  await expect(renter.getByRole("heading", { name: "Namaste Meena" })).toBeVisible();
  await renter.getByRole("link", { name: "Continue with mobile number" }).click();
  await signInWithOtp(renter, renterMobile);
  await expect(renter.getByRole("button", { name: "Open my rental" })).toBeVisible();
  await renter.getByRole("button", { name: "Open my rental" }).click();
  await expect(renter).toHaveURL(/\/portal$/);
  await expect(renter.getByRole("heading", { name: "Namaste Meena" })).toBeVisible();
  await expect(renter.getByRole("heading", { name: /Shanti Niwas · Room 1/ })).toBeVisible();
  await expect(renter.getByText("Room 2")).toHaveCount(0);
  await expect(renter.getByText("Suresh")).toHaveCount(0);
  await expect(renter.getByTestId("portal-owed")).toHaveText("₹3,000");

  // Her invoice and receipt.
  await renter.getByRole("link", { name: /Due .* INV\// }).first().click();
  await expect(renter.getByTestId("portal-invoice-balance")).toHaveText("₹3,000");
  await renter.getByRole("link", { name: /Receipt RCPT\// }).click();
  await expect(renter.getByRole("heading", { name: "Part-payment receipt" })).toBeVisible();
  const pdf = await renter.request.get((await renter.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // That payment predates her portal access, so there is nothing unread yet.
  await expect(renter.getByRole("link", { name: "Notifications", exact: true })).toBeVisible();

  // Someone else's invoice, and the landlord's pages, are off limits.
  await renter.goto(`/portal/invoices/${neighbourInvoiceId}`);
  await expect(renter.getByRole("heading", { name: /not found/i })).toBeVisible();
  await expect(renter.getByText("Suresh")).toHaveCount(0);
  await renter.goto("/dashboard");
  await expect(renter).toHaveURL(/\/portal$/);

  // Raise a repair request.
  await renter.getByRole("link", { name: "Request a repair" }).click();
  await renter.getByLabel("What needs fixing?").fill("Bathroom tap leaking");
  await renter.getByLabel("What kind of problem?").selectOption("plumbing");
  await renter.getByRole("button", { name: "Send request" }).click();
  await expect(renter.getByRole("heading", { name: "Bathroom tap leaking" })).toBeVisible();
  await expect(renter.getByText("Open", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // ---- Landlord handles it ----
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Notifications, 1 unread/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open maintenance/ })).toContainText("1");
  await page.getByRole("link", { name: /Notifications, 1 unread/ }).click();
  await page.getByRole("link", { name: /New repair request/ }).click();
  await expect(page.getByRole("heading", { name: "Bathroom tap leaking" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Internal note/ }).check();
  await page.getByLabel("Internal note (only your team sees this)").fill("Plumber quoted ₹600");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Plumber quoted ₹600")).toBeVisible();
  await page.getByRole("checkbox", { name: /Internal note/ }).uncheck();
  await page.getByLabel("Message to the renter (optional)").fill("Plumber will come tomorrow at 10");
  await page.getByRole("button", { name: "Start work" }).click();
  await expect(page.getByText("Status updated.")).toBeVisible();
  await page.getByRole("button", { name: "Mark resolved" }).click();
  await expect(page.getByText("In progress → Resolved")).toBeVisible();

  // The repair cost goes into expenses.
  await page.getByRole("link", { name: "Record expense" }).click();
  await page.getByLabel("Amount (₹)").fill("600");
  await page.getByLabel("Paid to (optional)").fill("Ramesh Plumber");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByRole("heading", { name: "Bathroom tap leaking" })).toBeVisible();
  await page.goto("/expenses");
  await expect(page.getByTestId("expense-total")).toHaveText("₹600");

  // ---- Renter sees the update, not the internal note ----
  await renter.goto("/portal");
  await renter.getByRole("link", { name: /Notifications, 2 unread/ }).click();
  await renter.getByRole("link", { name: /Bathroom tap leaking/ }).first().click();
  await expect(renter.getByText("Plumber will come tomorrow at 10")).toBeVisible();
  await expect(renter.getByText("In progress → Resolved")).toBeVisible();
  await expect(renter.getByText("Plumber quoted")).toHaveCount(0);
  // Every portal page fits a 320px-wide phone.
  await renter.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/portal", "/portal?invoices=all", "/portal/payments", "/portal/maintenance", "/portal/maintenance/new", "/portal/profile", "/portal/notifications", renter.url().replace(/^https?:\/\/[^/]+/, "")]) {
    await renter.goto(path);
    await renter.waitForLoadState("networkidle");
    const over = await renter.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
  await renterCtx.close();
});
