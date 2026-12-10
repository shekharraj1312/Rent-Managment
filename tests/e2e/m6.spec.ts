import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { clearRateLimits, onboardLandlord, randomMobile, spaced } from "./helpers";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

test.beforeEach(async () => {
  await clearRateLimits();
});

test("reports show the period and generation time, and the CSV download matches", async ({ page }) => {
  await onboardLandlord(page, "Reports Rentals");
  const monthStart = `${todayIST().slice(0, 8)}01`;
  await page.goto("/properties/new");
  await page.getByLabel("Property name").fill("Kadirabad House");
  await page.getByLabel("House / building and street").fill("Kadirabad");
  await page.getByLabel("PIN code").fill("846004");
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("link", { name: "Add unit" }).first().click();
  await page.getByLabel("Unit name or number").fill("Ground floor");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await page.getByRole("link", { name: "Start tenancy" }).click();
  await page.getByLabel("Full name").fill("=Bad Formula Kumar");
  await page.getByLabel("Mobile number").fill(spaced(randomMobile()));
  await page.getByLabel("Start date").fill(monthStart);
  await page.getByLabel("Monthly rent (₹)").fill("5500");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page.getByRole("heading", { name: "Rent account" })).toBeVisible();

  await page.getByRole("link", { name: "Reports" }).first().click();
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  await page.getByRole("link", { name: /Outstanding and overdue rent/ }).click();
  await expect(page.getByRole("heading", { name: "Outstanding and overdue rent" })).toBeVisible();
  await expect(page.getByTestId("report-period")).toContainText("Generated");
  await expect(page.getByRole("cell", { name: "=Bad Formula Kumar" })).toBeVisible();
  await expect(page.getByTestId("total-balance")).toContainText("5,500");

  const href = await page.getByRole("link", { name: "Download CSV" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/csv");
  expect(res.headers()["cache-control"]).toContain("no-store");
  const csv = await res.text();
  expect(csv).toContain("Outstanding and overdue rent");
  expect(csv).toContain("Generated,");
  expect(csv).toContain("'=Bad Formula Kumar"); // formula injection neutralised
  expect(csv).toContain("5500.00");
});

test("the platform admin area is invisible to customers, and Better Auth's admin API is switched off", async ({ page }) => {
  await onboardLandlord(page, "Curious Landlord");
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("Platform overview")).toHaveCount(0);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  const api = await page.request.get("/api/auth/admin/list-users");
  expect(api.status()).toBe(404);
  const impersonate = await page.request.post("/api/auth/admin/impersonate-user", { data: { userId: "x" } });
  expect(impersonate.status()).toBe(404);
});

test("every page carries the security headers", async ({ request }) => {
  const res = await request.get("/sign-in");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toContain("object-src 'none'");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("platform admin pages fit a 320px-wide phone", async ({ page }) => {
  const mobile = await onboardLandlord(page, "Admin Layout Org");
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(`update "user" set role = 'admin' where phone_number = $1`, [`+91${mobile}`]);
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const path of ["/admin", "/admin/organizations", "/admin/users"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, path).toBeLessThanOrEqual(0);
    }
  } finally {
    await c.query(`update "user" set role = 'user' where phone_number = $1`, [`+91${mobile}`]);
    await c.end();
  }
});
