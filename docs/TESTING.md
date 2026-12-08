# Testing

| Suite | Command | What it covers | DB |
|---|---|---|---|
| Unit | `pnpm test:unit` | Phone normalisation, role and permission matrix, organization validation, slugs | none |
| Integration | `pnpm test:integration` | Atomic organization creation and rollback, active-membership listing, membership constraints, **isolation**, audit immutability, OTP throttle | `DATABASE_URL_TEST`, **dropped and re-migrated each run** (refuses a DB name without "test") |
| E2E | `pnpm build && pnpm test:e2e` | WhatsApp-OTP sign-in → onboarding (validation) → dashboard → settings → sign-out; wrong OTP; invalid number; protected-route redirects; server-side session revocation. Runs on **Pixel 5 and desktop Chrome**. | dev DB (reads OTPs from `verification`) |

`pnpm test` runs unit and integration together.

## Release-blocking isolation suite

`tests/integration/isolation.test.ts` must grow with every organization-scoped resource. For each resource: two organizations and a renter; reads, writes and lists across the boundary must fail with the same generic error.

## Latest results (Milestone 1, 08 Dec 2026)

- lint ✅ · typecheck ✅ · build ✅
- Vitest: **42/42 passed** (unit + integration)
- Playwright: **10/10 passed** (5 tests × mobile + desktop), run twice
