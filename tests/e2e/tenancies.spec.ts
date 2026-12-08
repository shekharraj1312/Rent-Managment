import { expect, test } from "@playwright/test";
import { clearRateLimits, onboardLandlord, randomMobile, spaced } from "./helpers";

const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const plusDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

test.beforeEach(async () => {
  await clearRateLimits();
});

test("landlord starts a tenancy from a unit, the unit becomes occupied, overlaps are refused and notice is recorded", async ({ page }) => {
  await onboardLandlord(page, "Darbhanga Rentals");

  // Property and unit.
  await page.goto("/properties/new");
  await page.getByLabel("Property name").fill("Lalbagh House");
  await page.getByLabel("House / building and street").fill("Lalbagh Road");
  await page.getByLabel("PIN code").fill("846004");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("heading", { name: "Lalbagh House" })).toBeVisible();
  await page.getByRole("link", { name: "Add unit" }).first().click();
  await page.getByLabel("Unit name or number").fill("Room 2");
  await page.getByLabel("Expected monthly rent (₹, optional)").fill("6,000");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Room 2" })).toBeVisible();
  await expect(page.getByText("No tenancies yet")).toBeVisible();

  // Start a tenancy from the unit page; unit and rent are prefilled.
  await page.getByRole("link", { name: "Start tenancy" }).click();
  await expect(page.getByRole("heading", { name: "New tenancy" })).toBeVisible();
  await expect(page.getByLabel("Monthly rent (₹)")).toHaveValue(/6,?000/);
  const renterMobile = randomMobile();
  await page.getByLabel("Full name").fill("Ramesh Yadav");
  await page.getByLabel("Mobile number").fill(spaced(renterMobile));
  await page.getByLabel("Security deposit agreed (₹)").fill("12000");
  await page.getByRole("button", { name: "Save and activate" }).click();

  await expect(page.getByRole("heading", { name: "Ramesh Yadav" })).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "₹6,000 / month" })).toBeVisible();

  // The unit is now occupied and lists the tenancy.
  await page.getByRole("link", { name: "Lalbagh House · Room 2" }).first().click();
  await expect(page.getByRole("heading", { name: "Room 2" })).toBeVisible();
  await expect(page.getByText("Occupied").first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Ramesh Yadav/ })).toBeVisible();

  // A second, overlapping tenancy is refused.
  await page.getByRole("link", { name: "Plan next tenancy" }).click();
  await page.getByLabel("Full name").fill("Suresh Kumar");
  await page.getByLabel("Mobile number").fill(spaced(randomMobile()));
  await page.getByLabel("Security deposit agreed (₹)").fill("12000");
  await page.getByRole("button", { name: "Save and activate" }).click();
  await expect(page.getByText(/These dates overlap another tenancy on this unit/)).toBeVisible();

  // Record notice on the first tenancy.
  await page.goto("/tenancies");
  await page.getByRole("link", { name: /Ramesh Yadav/ }).click();
  await page.getByRole("button", { name: "Record notice" }).click();
  await page.getByLabel("Move-out date").fill(plusDays(todayIST(), 20));
  await page.getByRole("button", { name: "Save notice" }).click();
  await expect(page.getByText("Notice given", { exact: true })).toBeVisible();
  await expect(page.getByText("Notice recorded")).toBeVisible(); // timeline

  // The renter is listed and the dashboard checklist moves on.
  await page.goto("/renters");
  await expect(page.getByRole("link", { name: /Ramesh Yadav/ })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText("Start a tenancy and set the rent")).toHaveClass(/line-through/);
  await expect(page.getByText(/moving out within 30 days/)).toBeVisible();
});
