# RentEase

Rent management for landlords and tenants in India's tier-2 and tier-3 cities. The pilot city is Darbhanga, Bihar.

- **Product spec:** [docs/MANIFEST.md](docs/MANIFEST.md)
- **How we're building it:** [docs/APPROACH.md](docs/APPROACH.md)
- **Decisions and deviations from the spec:** [docs/DECISIONS.md](docs/DECISIONS.md)
- **Every screen, by scenario:** [docs/SCREENS.md](docs/SCREENS.md)

**Status:** Milestone 1 is complete. It covers project setup, the database, sign-in (WhatsApp OTP or email), creating and switching organizations, permission checks and the audit log.

## Requirements

- Node.js 22+ and pnpm 10 (`corepack enable`)
- PostgreSQL 16, either through Docker (`docker compose up -d`) or installed locally

## First-time setup

```bash
pnpm install
cp .env.example .env.local        # then set BETTER_AUTH_SECRET:
openssl rand -base64 32           # paste the output into BETTER_AUTH_SECRET
docker compose up -d              # Postgres with rentease_dev + rentease_test
pnpm db:migrate                   # apply migrations to rentease_dev
pnpm db:seed                      # optional: demo organization (development only)
pnpm dev                          # http://localhost:3000
```

If you don't use Docker, run `scripts/docker-init-test-db.sql` as a Postgres superuser (it creates the `rentease` role and both databases), then point the URLs in `.env.local` at them. The `rentease` role must **not** be a superuser or have `BYPASSRLS`, or row-level security is skipped and the RLS tests fail (ADR-043). If your Docker volume predates M6 (when `rentease` was the container's superuser), recreate it: `docker compose down -v && docker compose up -d`.

### Signing in locally

`OTP_PROVIDER=console` prints the WhatsApp code in the terminal running `pnpm dev`:

```
[dev-otp] WhatsApp OTP for +919876543210: 482913
```

Email verification and password-reset links are printed the same way (`EMAIL_PROVIDER=console`). Console providers are refused when `APP_ENV` is `staging` or `production`.

## Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | Generate route types, then `tsc --noEmit` |
| `pnpm test` | Unit and integration tests (Vitest). Integration tests **wipe** `DATABASE_URL_TEST` |
| `pnpm test:e2e` | Playwright on mobile and desktop. Run `pnpm build` first. Uses the dev DB |
| `pnpm db:generate --name <x>` | Create a migration from schema changes |
| `pnpm db:migrate` | Apply migrations (a controlled step; never automatic) |
| `pnpm auth:generate` | Regenerate the Better Auth tables with the official CLI |

## Project layout

```
src/
  app/                 routes: (auth), (dashboard), onboarding, select-organization, api/auth
  components/          ui (shadcn/ui), layout, forms, feedback states
  features/<feature>/  validation.ts, service.ts, actions.ts, UI components
  server/              auth, db, permissions, audit, integrations (OTP, email), env, logger
  db/schema, db/migrations
  lib/                 shared pure helpers (phone, ids, india, utils)
tests/                 unit, integration, e2e
docs/                  all project documentation
```
