/**
 * Builds the screen guide: signs in as each demo user, captures every screen
 * for each scenario into docs/screens/, and writes docs/SCREENS.md from the
 * same list so the pictures and the text never drift apart.
 * Run with `pnpm docs:screens` (after `pnpm db:seed` and `pnpm build`).
 * It changes demo data: it re-invites Priya Jha to the portal, and suspends
 * then reactivates the demo organization.
 */
import { writeFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { Client } from "pg";
import { clearRateLimits, readOtp, spaced } from "../e2e/helpers";

const ORG = "Mithila Rentals (Demo)";
const OWNER = "9000000001";
const MANAGER = "9000000002";
const PRIYA = "9000000103"; // demo renter seeded third (see scripts/seed.mts)
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };

type Shot = { file: string; title: string; text: string; desktop?: boolean };
type Section = { title: string; intro: string; shots: Shot[] };
const sections: Section[] = [];
let section: Section;
let counter = 0;

function startSection(title: string, intro: string) {
  section = { title, intro, shots: [] };
  sections.push(section);
}

async function sql<T = Record<string, string>>(query: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(query, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Waits for streamed content, then saves a full-page screenshot and records it for the guide. */
async function shot(page: Page, title: string, text: string, opts: { desktop?: boolean; fullPage?: boolean } = {}) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Loading…")).toHaveCount(0, { timeout: 15_000 });
  counter += 1;
  const file = `${String(counter).padStart(2, "0")}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}.jpg`;
  await page.screenshot({ path: `docs/screens/${file}`, fullPage: opts.fullPage ?? true, type: "jpeg", quality: 72 });
  section.shots.push({ file, title, text, desktop: opts.desktop });
}

async function visit(page: Page, path: string, title: string, text: string, opts: { desktop?: boolean; fullPage?: boolean } = {}) {
  await page.goto(path);
  await shot(page, title, text, opts);
}

async function signIn(page: Page, mobile: string) {
  await sql("delete from otp_send_attempts");
  await clearRateLimits();
  await page.getByLabel("Mobile number").fill(spaced(mobile));
  await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
  await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await readOtp(`+91${mobile}`));
  await page.getByRole("button", { name: "Verify and continue" }).click();
}

async function staffContext(browser: Browser, mobile: string, device: BrowserContextOptions = MOBILE): Promise<[BrowserContext, Page]> {
  const ctx = await browser.newContext(device);
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await signIn(page, mobile);
  await page.waitForURL(/\/(dashboard|select-organization)/);
  if (page.url().includes("select-organization")) await page.getByRole("button", { name: new RegExp(ORG.replace(/[()]/g, "\\$&")) }).click();
  await page.waitForURL(/\/dashboard/);
  return [ctx, page];
}

test("screen guide", async ({ browser }) => {
  const [org] = await sql<{ id: string }>("select id from organization where name = $1", [ORG]);
  expect(org, "Run `pnpm db:seed` first").toBeTruthy();
  const one = async (q: string, p: unknown[] = []) => (await sql<{ id: string }>(q, [org!.id, ...p]))[0]!.id;
  const tenancyOf = (name: string) =>
    one(
      `select t.id from tenancies t join tenancy_renters tr on tr.tenancy_id = t.id join renters r on r.id = tr.renter_id
       where t.organization_id = $1 and r.full_name = $2 order by t.start_date desc limit 1`,
      [name],
    );
  const ids = {
    lalbagh: await one("select id from properties where organization_id = $1 and name = 'Lalbagh Residency'"),
    flat101: await one("select u.id from property_units u join properties p on p.id = u.property_id where u.organization_id = $1 and p.name = 'Lalbagh Residency' and u.name = 'Flat 101'"),
    sunita: await one("select id from renters where organization_id = $1 and full_name = 'Sunita Devi'"),
    priyaRenter: await one("select id from renters where organization_id = $1 and full_name = 'Priya Jha'"),
    sunitaTenancy: await tenancyOf("Sunita Devi"),
    priyaTenancy: await tenancyOf("Priya Jha"),
    amitTenancy: await tenancyOf("Amit Mishra"),
    nehaTenancy: await tenancyOf("Neha Singh"),
    priyaOverdue: await one("select i.id from rent_invoices i where i.organization_id = $1 and i.tenancy_id = $2 and i.status = 'open' order by i.due_date limit 1", [await tenancyOf("Priya Jha")]),
    rakeshPartial: await one("select id from rent_invoices where organization_id = $1 and tenancy_id = $2 and status = 'partially_paid' limit 1", [await tenancyOf("Rakesh Kumar")]),
    sunitaPayment: await one("select id from payments where organization_id = $1 and tenancy_id = $2 order by paid_on desc limit 1", [await tenancyOf("Sunita Devi")]),
    ticket: await one("select id from maintenance_tickets where organization_id = $1 and title = 'Kitchen tap leaking'"),
  };
  const sunitaReceipt = await one("select id from rent_receipts where organization_id = $1 and payment_id = $2", [ids.sunitaPayment]);
  const priyaReceipt = await one("select r.id from rent_receipts r join payments p on p.id = r.payment_id where r.organization_id = $1 and p.tenancy_id = $2 limit 1", [ids.priyaTenancy]);

  // ---------------------------------------------------------------- 1
  startSection(
    "1. Signing in and getting started",
    "Everyone signs in with their mobile number and a one-time code sent on WhatsApp. There are no passwords to remember. A new landlord sets up their organization once.",
  );
  {
    const ctx = await browser.newContext(MOBILE);
    const page = await ctx.newPage();
    await visit(page, "/sign-in", "Sign in", "Enter the 10-digit mobile number. New users get an account automatically on first sign-in. Staff without WhatsApp can use the Email tab.");
    await sql("delete from otp_send_attempts");
    await page.getByLabel("Mobile number").fill(spaced(OWNER));
    await page.getByRole("button", { name: "Send code on WhatsApp" }).click();
    await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();
    await shot(page, "Enter the code", "The 6-digit code arrives on WhatsApp and is valid for 5 minutes. Three wrong tries end the code; resending is limited to protect the number.");
    await ctx.close();

    const fresh = await browser.newContext(MOBILE);
    const p2 = await fresh.newPage();
    await p2.goto("/sign-in");
    await signIn(p2, `98${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`);
    await p2.waitForURL(/onboarding/);
    await shot(p2, "Set up your organization", "A first-time landlord names their business and city. This creates the organization with them as owner.");
    await fresh.close();
  }

  // ---------------------------------------------------------------- 2
  const [ownerCtx, owner] = await staffContext(browser, OWNER);
  startSection(
    "2. Landlord: dashboard, properties and units",
    "Ramesh Jha owns Mithila Rentals (Demo): 3 properties and 9 units in Darbhanga. These screens are what an owner sees every day.",
  );
  await visit(owner, "/dashboard", "Dashboard", "Money to collect this month, overdue rent, money collected, deposits held, expenses and open repairs, plus anything that needs attention.");
  await visit(owner, "/select-organization?switch=1", "Switch organization", "People who work for more than one landlord switch between organizations here. The role in each is shown.");
  await visit(owner, "/properties", "Properties", "All properties with unit counts and occupancy. Search, filter by type or city, and see archived ones.");
  await visit(owner, `/properties/${ids.lalbagh}`, "Property details", "Address, units with their status and rent, the assigned property managers, and actions to add units or archive.");
  await visit(owner, "/properties/new", "Add a property", "Name, type, address with PIN code, amenities and an optional external owner.");
  await visit(owner, `/properties/${ids.lalbagh}/units/new`, "Add a unit", "A flat, room or shop with expected rent and usual deposit in rupees, area and furnishing.");
  await visit(owner, "/units", "Units", "Every unit across properties, filterable by status: vacant, reserved, occupied, under maintenance.");
  await visit(owner, `/units/${ids.flat101}`, "Unit details", "The unit's current tenancy and its full rental history. A vacant unit shows Start tenancy.");

  // ---------------------------------------------------------------- 3
  startSection(
    "3. Landlord: renters and tenancies",
    "A renter is a person; a tenancy is their agreement on one unit. The demo has current, upcoming and past tenancies.",
  );
  await visit(owner, "/renters", "Renters", "All renters with their mobile number, current home and portal access.");
  await visit(owner, `/renters/${ids.sunita}`, "Renter details", "Contact details, emergency contact, their tenancies, and the renter portal invitation.");
  await visit(owner, "/renters/new", "Add a renter", "Name and mobile are required. No ID numbers are stored.");
  await visit(owner, "/tenancies", "Tenancies", "Active, upcoming, ending and past tenancies with rent and dates.");
  await visit(owner, "/tenancies/new", "Start a tenancy", "Pick the unit and renter (new or existing), rent, deposit, due day, grace days and notice period. A preview shows the first bill. Save as a draft or activate.");
  await visit(owner, `/tenancies/${ids.sunitaTenancy}`, "Tenancy details", "Rent account (invoices, payments, advance), deposit ledger, terms history, timeline of every change, and actions: give notice, renew, change rent, add a co-renter, move out.");
  await visit(owner, `/tenancies/${ids.amitTenancy}`, "A past tenancy", "After move-out everything is kept: invoices, payments, the final statement and how the deposit was settled.");

  // ---------------------------------------------------------------- 4
  startSection(
    "4. Landlord: rent, payments, receipts and move-out",
    "Invoices are created automatically a few days before each month. Payments can be partial or cover several months; each gets a numbered receipt.",
  );
  await visit(owner, "/invoices", "Invoices: unpaid", "Unpaid invoices with amount due and due date. Tabs for overdue, paid, void and all.");
  await visit(owner, "/invoices?view=overdue", "Invoices: overdue", "Overdue means past the due date plus grace days, counted in India time.");
  await visit(owner, `/invoices/${ids.priyaOverdue}`, "Overdue invoice", "Lines with the calculation shown, payments against it, and actions: record payment, send reminder, share on WhatsApp, add a charge, adjust or void.");
  await visit(owner, `/invoices/${ids.rakeshPartial}`, "Part-paid invoice", "A partly paid invoice shows what was paid and what is still due.");
  await visit(owner, `/payments/new?tenancyId=${ids.priyaTenancy}`, "Record a payment", "Amount, how it was paid (cash, UPI, bank transfer, cheque), date and reference. It goes to the chosen invoice first, then the oldest dues; anything extra is kept as advance.");
  await visit(owner, "/payments", "Payments", "Every payment received with method and receipt number.");
  await visit(owner, `/payments/${ids.sunitaPayment}`, "Payment details", "Where the money went, and the option to reverse a payment recorded by mistake (with a reason).");
  await visit(owner, `/receipts/${sunitaReceipt}`, "Receipt", "Numbered receipt with the amount in words, ready to download as PDF or share on WhatsApp.");
  await visit(owner, `/tenancies/${ids.nehaTenancy}/move-out`, "Move out", "Pick the move-out date to see the final statement: the last month prorated, deductions, the deposit set against dues, and the refund.");

  // ---------------------------------------------------------------- 5
  startSection("5. Landlord: maintenance and expenses", "Repair requests come from renters (portal) or staff. Expenses record money spent on properties.");
  await visit(owner, "/maintenance", "Maintenance requests", "Open and in-progress requests first, urgent and high priority at the top.");
  await visit(owner, `/maintenance/${ids.ticket}`, "Maintenance request", "The full history, replies to the renter, internal notes the renter never sees, status buttons, and Record expense for the repair.");
  await visit(owner, "/maintenance/new", "New maintenance request", "Staff can raise a request for any unit.");
  await visit(owner, "/expenses", "Expenses", "Filter by property, category and dates, with the total. Mistakes are voided with a reason, never deleted.");
  await visit(owner, "/expenses/new", "Record an expense", "Property (and optionally unit), category, amount, date, payee and method.");

  // ---------------------------------------------------------------- 6
  startSection("6. Landlord: notifications", "In-app notices for staff, and a history of everything sent to renters.");
  await visit(owner, "/notifications", "Notifications inbox", "New repair requests, renter replies and other notices. The bell in the header shows the unread count.");
  await visit(owner, "/notifications?view=sent", "Sent to renters", "Every reminder and receipt sent to renters, in the portal or by email, with its delivery status. Failed emails can be retried.");

  // ---------------------------------------------------------------- 7
  startSection(
    "7. Landlord: reports",
    "Each report shows its period and when it was generated, filters by dates and property, and downloads as CSV for Excel or a CA.",
  );
  await visit(owner, "/reports", "Reports", "The eight reports.");
  const reports: [string, string, string][] = [
    ["collection", "Report: rent collection by month", "Rent billed and money collected each month, with the number of payments."],
    ["outstanding", "Report: outstanding and overdue", "Every unpaid invoice with renter, unit, balance and days overdue."],
    ["occupancy", "Report: occupancy", "Occupied, reserved, vacant and under-maintenance units per property, as of today."],
    ["property-pnl", "Report: property income and expenses", "Rent collected, expenses and net per property. Deposits are not counted as income."],
    ["payment-methods", "Report: payment methods", "How renters paid: cash, UPI, bank transfer, cheque."],
    ["expiries", "Report: tenancy expiries", "Agreements ending or moving out in the period."],
    ["expenses", "Report: expense summary", "Expenses by category."],
    ["deposits", "Report: deposit liability", "Per tenancy: deposit agreed, received, deducted, refunded and still held."],
  ];
  for (const [type, title, text] of reports) await visit(owner, `/reports/${type}`, title, text);

  // ---------------------------------------------------------------- 8
  startSection("8. Landlord: team and settings", "Owners invite staff and control what each role can do.");
  await visit(owner, "/team", "Team", "Members with roles (owner, admin, property manager, accountant), invitations by mobile or email, and property assignments.");
  await visit(owner, "/settings", "Settings", "Organization details, billing (invoice lead days, landlord PAN for receipts) and rent reminder schedule.");

  // ---------------------------------------------------------------- 9
  startSection(
    "9. Property manager",
    "Kavita Thakur is a property manager assigned only to Donar Girls PG. She sees and acts on that property only.",
  );
  {
    const [ctx, pm] = await staffContext(browser, MANAGER);
    await visit(pm, "/dashboard", "Manager's dashboard", "The same dashboard, limited to her assigned property.");
    await visit(pm, "/properties", "Manager's properties", "Only Donar Girls PG is listed.");
    await visit(pm, "/invoices?view=all", "Manager's invoices", "Only invoices for her property's tenancies.");
    await visit(pm, "/reports/collection", "Manager's report", "Reports cover only her property, and she can view them but not download CSV.");
    await visit(pm, `/properties/${ids.lalbagh}`, "Another property is hidden", "Opening a property she isn't assigned to shows Page not found, the same as an address that doesn't exist.");
    await ctx.close();
  }

  // ---------------------------------------------------------------- 10
  startSection(
    "10. Renter portal",
    "Priya Jha rents Flat 201. The landlord shares a one-time link; she signs in with her own mobile and sees only her own rental.",
  );
  // Fresh link each run: end any earlier portal access for Priya.
  await sql("update renter_user_links set revoked_at = now() where organization_id = $1 and renter_id = $2 and revoked_at is null", [org!.id, ids.priyaRenter]);
  await owner.goto(`/renters/${ids.priyaRenter}`);
  await owner.getByRole("button", { name: /Invite to portal|Create a new portal link/ }).click();
  const linkBox = owner.getByLabel("Invitation link");
  await expect(linkBox).toBeVisible();
  await shot(owner, "Invite a renter to the portal", "The landlord creates a one-time link (valid 7 days) and shares it on WhatsApp or copies it.");
  const claimUrl = new URL(await linkBox.inputValue());
  {
    const ctx = await browser.newContext(MOBILE);
    const renter = await ctx.newPage();
    await visit(renter, claimUrl.pathname, "Open the invitation", "The renter sees who invited them and a masked mobile number, then signs in with that number.");
    await renter.getByRole("link", { name: "Continue with mobile number" }).click();
    await signIn(renter, PRIYA);
    await renter.waitForURL(/\/claim\//);
    await shot(renter, "Confirm access", "Only a login whose verified mobile matches the renter's can open the rental, so a forwarded link is useless to anyone else.");
    await renter.getByRole("button", { name: "Open my rental" }).click();
    await renter.waitForURL(/\/portal$/);
    await shot(renter, "Renter home", "What she owes and when it's due, overdue amounts, monthly rent, deposit held, landlord contact and invoices to pay.");
    await visit(renter, `/portal/invoices/${ids.priyaOverdue}`, "Renter's invoice", "The invoice lines and any payments against it.");
    await visit(renter, "/portal/payments", "Renter's payments", "Every payment with its receipt.");
    await visit(renter, `/portal/receipts/${priyaReceipt}`, "Renter's receipt", "The receipt, downloadable as PDF.");
    await visit(renter, "/portal/maintenance", "Renter's repair requests", "Her requests and their status.");
    await visit(renter, `/portal/maintenance/${ids.ticket}`, "Repair request thread", "Replies from the landlord and status changes. Internal staff notes never appear here.");
    await visit(renter, "/portal/maintenance/new", "Raise a repair request", "Category and details for her current home.");
    await visit(renter, "/portal/notifications", "Renter's notifications", "Receipts, reminders and repair updates.");
    await visit(renter, "/portal/profile", "Renter's profile", "She can update her email and how she is contacted. Name and mobile stay with the landlord.");
    await visit(renter, `/portal/invoices/${ids.rakeshPartial}`, "Someone else's invoice is hidden", "Opening another renter's invoice shows Page not found.");
    await ctx.close();
  }

  // ---------------------------------------------------------------- 11
  startSection(
    "11. Platform admin (RentEase staff)",
    "Platform staff see counts and health, never customers' tenancies, renters or payments. Contact details are masked. Every action needs a reason and is logged.",
  );
  const setRole = (role: string) => sql(`update "user" set role = $1 where phone_number = $2`, [role, `+91${OWNER}`]);
  await setRole("admin");
  try {
    await visit(owner, "/admin", "Platform overview", "Platform counts, notification delivery, background job runs and the log of admin actions.");
    await visit(owner, "/admin/organizations?q=Demo", "Organizations", "Activity counts and status for each organization.");
    await visit(owner, "/admin/users?q=Demo", "Users", "Logins with masked mobile and email, for abuse review.");
    await owner.goto("/admin/organizations?q=Demo");
    await owner.getByRole("button", { name: `Suspend ${ORG}` }).click();
    await owner.getByLabel("Reason (recorded in the audit log)").fill("Demo: payment dispute under review");
    await shot(owner, "Suspend an organization", "Suspending needs a reason. Members are locked out and no invoices or reminders are sent; nothing is deleted.");
    await owner.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(owner.getByText(/Suspended \d/)).toBeVisible();
    await shot(owner, "Suspended organization", "The organization is marked suspended with the reason, and can be reactivated.");
    {
      const ctx = await browser.newContext(MOBILE);
      const page = await ctx.newPage();
      await page.goto("/sign-in");
      await signIn(page, MANAGER);
      await page.waitForURL(/select-organization/);
      await shot(page, "What members see when suspended", "Members can't open a suspended organization. They are told to contact RentEase support.");
      await ctx.close();
    }
    await owner.getByRole("button", { name: `Reactivate ${ORG}` }).click();
    await owner.getByLabel("Reason (recorded in the audit log)").fill("Demo: resolved with the owner");
    await owner.getByRole("button", { name: "Reactivate", exact: true }).click();
    await expect(owner.getByText("Active").first()).toBeVisible();
  } finally {
    await sql("update organization_settings set suspended_at = null, suspended_reason = null where organization_id = $1", [org!.id]);
    await setRole("user");
  }
  await visit(owner, "/admin", "Admin area is hidden from customers", "Anyone who isn't platform staff gets Page not found at /admin.");
  await ownerCtx.close();

  // ---------------------------------------------------------------- 12
  startSection("12. On a computer", "Every screen also works on a laptop or desktop. A few examples at 1280 pixels wide.");
  {
    const [ctx, desk] = await staffContext(browser, OWNER, DESKTOP);
    await visit(desk, "/dashboard", "Dashboard on a computer", "The same dashboard with more room.", { desktop: true });
    await visit(desk, "/invoices?view=all", "Invoices on a computer", "All invoices with status.", { desktop: true });
    await visit(desk, `/tenancies/${ids.sunitaTenancy}`, "Tenancy on a computer", "Rent account, deposit and timeline side by side.", { desktop: true });
    await visit(desk, "/reports/outstanding", "Report on a computer", "The full table without scrolling sideways.", { desktop: true });
    await ctx.close();
  }

  writeGuide();
});

function writeGuide() {
  const toc = sections.map((s) => `- [${s.title}](#${s.title.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")})`).join("\n");
  const body = sections
    .map((s) => {
      const shots = s.shots
        .map((x) => `### ${x.title}\n\n${x.text}\n\n<img src="screens/${x.file}" alt="${x.title}" width="${x.desktop ? 720 : 320}">\n`)
        .join("\n");
      return `## ${s.title}\n\n${s.intro}\n\n${shots}`;
    })
    .join("\n");
  const count = sections.reduce((n, s) => n + s.shots.length, 0);
  writeFileSync(
    "docs/SCREENS.md",
    `# RentEase screen guide

Every screen in RentEase, grouped by who uses it and what they are doing. ${count} screens, captured from the demo organization **${ORG}** (\`pnpm db:seed\`) on a phone-sized screen (390 pixels wide), the way most landlords and renters will use it. Section 12 shows a few screens on a computer.

Demo people: owner Ramesh Jha, property manager Kavita Thakur (Donar Girls PG only) and renter Priya Jha (Flat 201, Lalbagh Residency). Names, numbers and amounts are made up.

To regenerate after the app changes: \`pnpm db:seed\` (once), \`pnpm build\`, then \`pnpm docs:screens\`. This file is written by \`tests/screens/screens.spec.ts\`; edit that file rather than this one.

${toc}

${body}`,
  );
}
