# Testing

| Suite | Command | What it covers | DB |
|---|---|---|---|
| Unit | `pnpm test:unit` | Phone normalisation, role and permission matrix, organization validation, slugs, money (paise parsing, INR formatting), IST dates, nested form errors, team rules, safe `next` redirect, business dates (month clamping, IST today), first-bill proration, rent-reminder schedule, billing periods (calendar/anniversary, prorating, rent in force), document numbers and financial years, oldest-first allocation, amount in words | none |
| Integration | `pnpm test:integration` | Atomic organization creation and rollback, active-membership listing, membership constraints, **isolation**, audit immutability, OTP throttle, properties/units (paise, duplicates, archive rules, status rules), team (invite accept/mismatch/expiry/revoke/regenerate, last owner, suspend/remove), property-manager scoping, renters (duplicates, archive rules, scoping), tenancies (activate/schedule, unit sync, **two simultaneous overlapping activations → one fails**, constraint bypass, notice/withdraw, renew, revise, cancel, co-renters, terms and events immutability, daily promotion job), billing (generation and numbering, **concurrent generation creates each period once**, FY rollover, billing start, lead days, partial and multiple payments, preferred invoice and oldest-first, advance credit, **payment idempotency race**, reversal unwinding credit, ledger immutability and DB balance checks, adjustments, charges, void, overdue, cancel rules, deposit ledger, **move-out** full and prorated), renter portal (claim flow: valid, wrong or unverified mobile, used, replaced, expired; **renter sees only their own tenancy, invoices, payments and receipts**; co-renters, two landlords, revoke; contact update), maintenance (renter → staff notice, replies and status to renter, internal notes hidden, transitions, append-only thread, property-manager scoping), expenses (totals, void, guard trigger, scoping), notifications (receipt in-app and email, reminder schedule and idempotency, manual reminder once a day, immutability) | `DATABASE_URL_TEST`, **dropped and re-migrated each run** (refuses a DB name without "test") |
| E2E | `pnpm build && pnpm test:e2e` | WhatsApp-OTP sign-in → onboarding (validation) → dashboard → settings → sign-out; wrong OTP; invalid number; protected-route redirects; server-side session revocation; add properties and units → invite a property manager by mobile → they sign in via the link and accept → after assignment they see only that property (direct URL to another is a 404) → link is single-use; add a tenancy from a unit and activate → unit occupied → overlapping tenancy refused → record notice → dashboard updates; activate a tenancy → invoice created → part payment with UPI → receipt page and PDF → full payment → paid → deposit received → move-out with refund → unit vacant; billing pages fit 320px; **renter portal journey**: landlord invites → renter claims with OTP in a second browser → sees only their own home, invoice, receipt and PDF (neighbour's invoice is not found) → raises a repair → landlord gets the notification, adds an internal note, replies, resolves and records the expense → renter sees the update but not the note; portal and new staff pages fit 320px. Runs on **Pixel 5 and desktop Chrome**. | dev DB (reads OTPs from `verification`) |

`pnpm test` runs unit and integration together.

## Release-blocking isolation suite

`tests/integration/isolation.test.ts` must grow with every organization-scoped resource. For each resource: two organizations and a renter; reads, writes and lists across the boundary must fail with the same generic error.

## Latest results (Milestone 6, 09 Dec 2026)

See [docs/milestones/M6.md](milestones/M6.md#results). The §13.2 acceptance criteria are mapped to tests in [ACCEPTANCE.md](ACCEPTANCE.md).

M6 adds:

- **Integration tests**
  - reports: every report's figures, filters, property-manager scope, permissions, CSV format and formula escaping
  - row-level security: every org table is forced, the app role can't bypass it, cross-org rows are invisible and writes are refused
  - platform admin: masked data, suspend and reactivate an organization or a login, audit, job runs
  - app rate limits
  - webhook-event uniqueness
  - reports added to the isolation suite
- **E2E tests**
  - report page and CSV download
  - `/admin` and Better Auth's admin API return 404 for customers
  - security headers
  - report pages at 320px
- **`pnpm check:bundle`**: scans the built client bundle for secrets

The test database role must not be a superuser or have BYPASSRLS. Docker and CI create it that way (`scripts/docker-init-test-db.sql`).

## Milestone 5 results (09 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **222/222 passed** (114 unit + 108 integration)
- Playwright: **20/20 passed** (10 tests × mobile + desktop)

## Milestone 4 results (08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **192/192 passed** (102 unit + 90 integration)
- Playwright: **18/18 passed** (9 tests × mobile + desktop)

## Milestone 3 results (08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **153/153 passed** (88 unit + 65 integration)
- Playwright: **16/16 passed** (8 tests × mobile + desktop)

## Milestone 2 results (08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **119/119 passed** (77 unit + 42 integration)
- Playwright: **14/14 passed** (7 tests × mobile + desktop, including a 320px no-sideways-scroll check)

## Milestone 1 results (08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **42/42 passed** (unit + integration)
- Playwright: **10/10 passed** (5 tests × mobile + desktop), run twice
