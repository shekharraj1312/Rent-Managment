# Testing

| Suite | Command | What it covers | DB |
|---|---|---|---|
| Unit | `pnpm test:unit` | Phone normalisation, role and permission matrix, organization validation, slugs, money (paise parsing, INR formatting), IST dates, nested form errors, team rules, safe `next` redirect | none |
| Integration | `pnpm test:integration` | Atomic organization creation and rollback, active-membership listing, membership constraints, **isolation**, audit immutability, OTP throttle, properties/units (paise, duplicates, archive rules, status rules), team (invite accept/mismatch/expiry/revoke/regenerate, last owner, suspend/remove), property-manager scoping | `DATABASE_URL_TEST`, **dropped and re-migrated each run** (refuses a DB name without "test") |
| E2E | `pnpm build && pnpm test:e2e` | WhatsApp-OTP sign-in → onboarding (validation) → dashboard → settings → sign-out; wrong OTP; invalid number; protected-route redirects; server-side session revocation; add properties and units → invite a property manager by mobile → they sign in via the link and accept → after assignment they see only that property (direct URL to another is a 404) → link is single-use. Runs on **Pixel 5 and desktop Chrome**. | dev DB (reads OTPs from `verification`) |

`pnpm test` runs unit and integration together.

## Release-blocking isolation suite

`tests/integration/isolation.test.ts` must grow with every organization-scoped resource. For each resource: two organizations and a renter; reads, writes and lists across the boundary must fail with the same generic error.

## Latest results (Milestone 2, 08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **119/119 passed** (77 unit + 42 integration)
- Playwright: **14/14 passed** (7 tests × mobile + desktop, including a 320px no-sideways-scroll check)

## Milestone 1 results (08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **42/42 passed** (unit + integration)
- Playwright: **10/10 passed** (5 tests × mobile + desktop), run twice
