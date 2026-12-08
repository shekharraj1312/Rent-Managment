import { expect, test } from "@playwright/test";
import { clearRateLimits, onboardLandlord, randomMobile, signInWithOtp, spaced } from "./helpers";

test.beforeEach(async () => {
  await clearRateLimits();
});

test("landlord adds properties and units; an invited property manager sees only the assigned property", async ({ page, browser }) => {
  await onboardLandlord(page, "Mithila Homes");

  // --- Add a property with units ---
  await page.goto("/properties");
  await expect(page.getByText("No properties yet")).toBeVisible();
  await page.getByRole("link", { name: "Add property" }).first().click();
  await page.getByLabel("Property name").fill("Laheriasarai House");
  await page.getByLabel("House / building and street").fill("Near Tower Chowk");
  await page.getByLabel("PIN code").fill("846001");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("heading", { name: "Laheriasarai House" })).toBeVisible();

  await page.getByRole("link", { name: "Add unit" }).first().click();
  await page.getByLabel("Unit name or number").fill("Flat 101");
  await page.getByLabel("Expected monthly rent (₹, optional)").fill("7,500");
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Flat 101" })).toBeVisible();
  await expect(page.getByText("₹7,500").first()).toBeVisible();

  // A second property the manager must NOT see.
  await page.goto("/properties/new");
  await page.getByLabel("Property name").fill("Main Road Shops");
  await page.getByLabel("House / building and street").fill("Station Road");
  await page.getByLabel("PIN code").fill("846004");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByRole("heading", { name: "Main Road Shops" })).toBeVisible();

  await page.goto("/dashboard");
  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary.getByText("Properties")).toBeVisible();
  await expect(summary.locator("p.text-2xl").first()).toHaveText("2");

  // --- Invite a property manager by mobile ---
  const managerMobile = randomMobile();
  await page.goto("/team");
  await page.getByLabel("Mobile number or email").fill(spaced(managerMobile));
  await page.getByLabel("Role").selectOption("property_manager");
  await page.getByRole("button", { name: "Create invitation" }).click();
  const linkInput = page.getByLabel("Invitation link");
  await expect(linkInput).toBeVisible();
  const inviteUrl = await linkInput.inputValue();
  expect(inviteUrl).toMatch(/\/invite\/[A-Za-z0-9_-]{40,}$/);
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", new RegExp(`^https://wa\\.me/91${managerMobile}\\?text=`));
  await expect(page.getByText(`+91 ${spaced(managerMobile)}`)).toBeVisible(); // pending list

  // --- Manager accepts in a separate browser ---
  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  await manager.goto(new URL(inviteUrl).pathname);
  await expect(manager.getByRole("heading", { name: "Join Mithila Homes" })).toBeVisible();
  await expect(manager.getByText("Property manager")).toBeVisible();
  await manager.getByRole("link", { name: "Sign in to accept" }).click();
  await expect(manager).toHaveURL(/\/sign-in\?next=%2Finvite%2F/);
  await signInWithOtp(manager, managerMobile);
  await expect(manager).toHaveURL(/\/invite\//);
  await manager.getByRole("button", { name: "Accept and join" }).click();
  await expect(manager).toHaveURL(/\/dashboard$/);
  await expect(manager.getByRole("main").getByText("Mithila Homes")).toBeVisible();

  // Nothing assigned yet: no properties visible.
  await manager.goto("/properties");
  await expect(manager.getByText("No properties assigned to you")).toBeVisible();

  // --- Owner assigns only the first property ---
  await page.goto("/properties");
  await page.getByRole("link", { name: /Laheriasarai House/ }).click();
  await page.getByRole("checkbox", { name: new RegExp(spaced(managerMobile)) }).check();
  await page.getByRole("button", { name: "Save managers" }).click();
  await expect(page.getByText("Managers updated.")).toBeVisible();
  const forbiddenUrl = await (async () => {
    await page.goto("/properties");
    await page.getByRole("link", { name: /Main Road Shops/ }).click();
    await expect(page.getByRole("heading", { name: "Main Road Shops" })).toBeVisible();
    return page.url();
  })();

  await manager.goto("/properties");
  await expect(manager.getByRole("link", { name: /Laheriasarai House/ })).toBeVisible();
  await expect(manager.getByText("Main Road Shops")).toHaveCount(0);
  await manager.goto("/units");
  await expect(manager.getByText("Flat 101")).toBeVisible();

  // Direct URL to the unassigned property is a plain 404 (no existence leak).
  await manager.goto(new URL(forbiddenUrl).pathname);
  await expect(manager.getByText("Main Road Shops")).toHaveCount(0);
  await expect(manager.getByRole("heading", { name: /not found/i })).toBeVisible();

  // Managers can't invite people.
  await manager.goto("/team");
  await expect(manager.getByLabel("Mobile number or email")).toHaveCount(0);

  // The link is single-use.
  await manager.goto(new URL(inviteUrl).pathname);
  await expect(manager.getByText("This invitation has already been used.")).toBeVisible();
  await managerContext.close();
});
