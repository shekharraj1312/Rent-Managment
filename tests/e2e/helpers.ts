import { expect, type Page } from "@playwright/test";
import { config } from "dotenv";
import { Client } from "pg";

config({ path: ".env.local", quiet: true });

async function withDb<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Reads the latest OTP for a number (works only with OTP_PROVIDER=console, dev DB). */
export function readOtp(phoneE164: string): Promise<string> {
  return withDb(async (c) => {
    const { rows } = await c.query<{ value: string }>(
      "select value from verification where identifier = $1 order by created_at desc limit 1",
      [`phone-number-otp-${phoneE164}`],
    );
    if (!rows[0]) throw new Error("no OTP found");
    return rows[0].value.split(":")[0]!;
  });
}

/** Clears Better Auth's per-IP limiter (every E2E test shares one IP). Dev DB only. */
export function clearRateLimits() {
  return withDb(async (c) => {
    await c.query("delete from rate_limit");
    await c.query("delete from action_rate_limits");
  });
}

export function randomMobile() {
  return `9${Math.floor(100000000 + Math.random() * 899999999)}`;
}

export const spaced = (mobile: string) => mobile.replace(/(\d{5})(\d{5})/, "$1 $2");

/** Signs in with the phone OTP flow from whatever sign-in page is open. */
export async function signInWithOtp(page: Page, mobile: string) {
  await page.getByLabel("Mobile number").fill(spaced(mobile));
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await readOtp(`+91${mobile}`));
  await page.getByRole("button", { name: "Verify and continue" }).click();
}

/** New landlord: sign in, create an organization, land on the dashboard. */
export async function onboardLandlord(page: Page, orgName: string) {
  const mobile = randomMobile();
  await page.goto("/sign-in");
  await signInWithOtp(page, mobile);
  await expect(page.getByRole("heading", { name: "Set up your organization" })).toBeVisible();
  await page.getByLabel("Business or landlord name").fill(orgName);
  await page.getByLabel("Your full name").fill("Ravi Kumar");
  await page.getByLabel("City").fill("Darbhanga");
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return mobile;
}
