import { expect, test } from "@playwright/test";
import { clearRateLimits, randomMobile, readOtp } from "./helpers";

test.beforeEach(async () => {
  await clearRateLimits();
});

test("landlord signs in with WhatsApp OTP, creates an organization and sees the dashboard", async ({ page }) => {
  const mobile = randomMobile();

  await page.goto("/sign-in");
  await page.getByLabel("Mobile number").fill(mobile.replace(/(\d{5})(\d{5})/, "$1 $2"));
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();

  const code = await readOtp(`+91${mobile}`);
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify and continue" }).click();

  // First sign-in: no organization yet -> onboarding.
  await expect(page.getByRole("heading", { name: "Set up your organization" })).toBeVisible();
  await expect(page.getByLabel("Contact mobile (optional)")).toHaveValue(`+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`);

  // Validation errors are shown inline.
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByText("Enter at least 2 characters")).toBeVisible();

  await page.getByLabel("Business or landlord name").fill("Mithila Rentals");
  await page.getByLabel("Your full name").fill("Ravi Kumar");
  await page.getByLabel("City").fill("Darbhanga");
  await page.getByRole("button", { name: "Create organization" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Welcome" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Mithila Rentals")).toBeVisible();
  await expect(page.getByText("Create your organization")).toBeVisible();

  // Settings shows what was saved.
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("City")).toHaveValue("Darbhanga");
  await expect(page.getByLabel("Business or landlord name")).toHaveValue("Mithila Rentals");
  await expect(page.getByText("Your role here: Owner")).toBeVisible();

  // Sign out returns to sign-in, and protected pages redirect.
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("wrong OTP is rejected with a clear message", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Mobile number").fill(randomMobile());
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByText("That code is incorrect or has expired.")).toBeVisible();
});

test("invalid mobile number is rejected before sending", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Mobile number").fill("12345");
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await expect(page.getByText("Enter a valid 10-digit Indian mobile number.")).toBeVisible();
});

test("signed-out users are redirected away from protected pages", async ({ page }) => {
  for (const path of ["/dashboard", "/settings", "/onboarding", "/select-organization"]) {
    await page.goto(path);
    // The proxy remembers where the user was going (validated by safeNextPath).
    await expect(page).toHaveURL(path === "/dashboard" ? /\/sign-in$/ : new RegExp(`/sign-in\\?next=${encodeURIComponent(path)}$`));
  }
});

test("sign-out really revokes the session on the server", async ({ page }) => {
  const mobile = randomMobile();
  await page.goto("/sign-in");
  await page.getByLabel("Mobile number").fill(mobile);
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await readOtp(`+91${mobile}`));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("heading", { name: "Set up your organization" })).toBeVisible();

  const cookiesBefore = await page.context().cookies();
  const token = cookiesBefore.find((c) => c.name.endsWith("session_token"));
  expect(token).toBeDefined();

  const status = await page.evaluate(async () => (await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status);
  expect(status).toBe(200);

  // Replaying the old cookie must not work: the session is gone server-side.
  await page.context().addCookies([token!]);
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/sign-in$/);
});
