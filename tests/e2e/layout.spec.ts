import { expect, test } from "@playwright/test";
import { clearRateLimits, onboardLandlord } from "./helpers";
test("key pages fit a 320px-wide phone without sideways scrolling", async ({ page }) => {
  await clearRateLimits();
  await onboardLandlord(page, "Overflow Org");
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/dashboard", "/properties", "/properties/new", "/units", "/renters", "/renters/new", "/tenancies", "/tenancies/new", "/invoices", "/payments", "/payments/new", "/maintenance", "/maintenance/new", "/expenses", "/expenses/new", "/notifications", "/notifications?view=sent", "/team", "/settings", "/reports", "/reports/collection", "/reports/deposits"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
});
