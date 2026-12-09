import { expect, test } from "@playwright/test";
import { clearRateLimits, onboardLandlord, randomMobile, spaced } from "./helpers";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

test.beforeEach(async () => {
  await clearRateLimits();
});

test("activation bills rent, a partial then a full payment issue receipts with a PDF, and move-out frees the unit", async ({ page }) => {
  await onboardLandlord(page, "Billing Rentals");
  const today = todayIST();
  const monthStart = `${today.slice(0, 8)}01`;

  await page.goto("/properties/new");
  await page.getByLabel("Property name").fill("Laheriasarai Flats");
  await page.getByLabel("House / building and street").fill("Station Road");
  await page.getByLabel("PIN code").fill("846001");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("heading", { name: "Laheriasarai Flats" })).toBeVisible();
  await page.getByRole("link", { name: "Add unit" }).first().click();
  await page.getByLabel("Unit name or number").fill("Flat 1A");
  await page.getByLabel("Expected monthly rent (₹, optional)").fill("6000");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Flat 1A" })).toBeVisible();

  // Tenancy from the 1st of this month: one full month billed on activation.
  await page.getByRole("link", { name: "Start tenancy" }).click();
  await page.getByLabel("Full name").fill("Anita Devi");
  await page.getByLabel("Mobile number").fill(spaced(randomMobile()));
  await page.getByLabel("Start date").fill(monthStart);
  await page.getByLabel("Security deposit agreed (₹)").fill("12000");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page.getByRole("heading", { name: "Anita Devi" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rent account" })).toBeVisible();
  await expect(page.getByRole("link", { name: /INV\/\d{4}-\d{2}\/000001/ })).toBeVisible();

  // The invoice is listed as unpaid.
  await page.goto("/invoices");
  await expect(page.getByRole("link", { name: /Anita Devi · INV\/.*000001/ })).toBeVisible();
  await page.getByRole("link", { name: /Anita Devi · INV\/.*000001/ }).click();
  await expect(page.getByRole("heading", { name: /Invoice INV\// })).toBeVisible();
  // Due on the 5th with 3 grace days: from the 9th of the month the same invoice reads "Overdue".
  await expect(page.getByText(/^(Unpaid|Overdue)$/).filter({ visible: true }).last()).toBeVisible();

  // Partial payment against this invoice.
  await page.getByRole("link", { name: "Record payment" }).click();
  await expect(page.getByRole("heading", { name: "Record payment" })).toBeVisible();
  await page.getByLabel("Amount received (₹)").fill("2000");
  await page.getByLabel("How was it paid?").selectOption("upi");
  await page.getByLabel("Reference (optional)").fill("UTR123456");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("heading", { name: /Receipt RCPT\/.*000001/ })).toBeVisible();
  await expect(page.getByText("Payment recorded.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Part-payment receipt" })).toBeVisible();
  await expect(page.getByText("Rupees Two Thousand only")).toBeVisible();

  // The PDF downloads for the signed-in landlord.
  const pdfHref = await page.getByRole("link", { name: "Download PDF" }).getAttribute("href");
  const pdf = await page.request.get(pdfHref!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // Pay the rest from the tenancy page.
  await page.goto("/invoices?view=all");
  await page.getByRole("link", { name: /Anita Devi · INV\/.*000001/ }).click();
  await expect(page.getByText(/^(Partly paid|Overdue)$/).filter({ visible: true }).last()).toBeVisible();
  await page.getByRole("link", { name: "Record payment" }).click();
  await page.getByLabel("Amount received (₹)").fill("4000");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("heading", { name: /Receipt RCPT\/.*000002/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rent receipt" })).toBeVisible();

  await page.goto("/invoices?view=paid");
  await expect(page.getByRole("link", { name: /Anita Devi · INV\/.*000001/ })).toBeVisible();
  await page.goto("/payments");
  await expect(page.getByRole("link", { name: /Anita Devi · RCPT\/.*000001/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Anita Devi · RCPT\/.*000002/ })).toBeVisible();

  // Billing pages with real rows fit a 320px phone.
  await page.goto("/tenancies");
  await page.getByRole("link", { name: /Anita Devi/ }).click();
  await expect(page.getByRole("heading", { name: "Rent account" })).toBeVisible();
  const tenancyUrl = page.url();
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of [tenancyUrl, "/invoices?view=all", "/payments"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(size);

  // Deposit received, then move out today and refund it.
  await page.goto(tenancyUrl);
  await page.getByRole("button", { name: "Record deposit money" }).click();
  await page.getByLabel("Amount (₹)").fill("12000");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("definition").filter({ hasText: "₹12,000" }).first()).toBeVisible();
  await expect(page.getByText("Received", { exact: true }).filter({ visible: true })).toBeVisible();

  await page.getByRole("link", { name: "Move out" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Move out" })).toBeVisible();
  await page.getByLabel("Date the unit was handed back").fill(today);
  await page.getByRole("button", { name: "Prepare final statement" }).click();
  await page.getByRole("checkbox", { name: /handed back the unit and keys/ }).check();
  await page.getByRole("button", { name: "Complete move-out" }).click();
  await expect(page.getByText("Move-out recorded. The unit is now vacant.")).toBeVisible();
  await expect(page.getByText("Moved out", { exact: true }).filter({ visible: true }).first()).toBeVisible();

  await page.getByRole("link", { name: "Laheriasarai Flats · Flat 1A" }).first().click();
  await expect(page.getByRole("heading", { name: "Flat 1A" })).toBeVisible();
  await expect(page.getByText("Vacant").filter({ visible: true }).first()).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByText("Record your first rent payment")).toHaveClass(/line-through/);
});
