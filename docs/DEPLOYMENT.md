# Deployment

Not deployed yet: no Neon or Vercel accounts exist (owner decision D6). This is the runbook to follow when they do.

## Environments

| | Database | `APP_ENV` | OTP / email | Seed data |
|---|---|---|---|---|
| Local | Docker or local Postgres | `development` | console | `pnpm db:seed` allowed |
| CI | Postgres service container | `test` | console | none |
| Staging | Neon branch `staging` | `staging` | WhatsApp / Resend | refused |
| Production | Neon `main` | `production` | WhatsApp / Resend | refused |

`pnpm db:seed` refuses to run when `APP_ENV` is `staging` or `production`. Never point a development `.env.local` at a production database.

## Database roles (do this first)

Row-level security (ADR-043) does nothing for a role that is a superuser or has `BYPASSRLS`. On Neon, roles created in the console belong to `neon_superuser`, which can bypass RLS, so the app must **not** run as the console-created owner role.

1. Keep the console-created owner role (e.g. `neondb_owner`) for migrations only. Its **direct** URL goes in `DATABASE_URL_DIRECT`, used by the migration step and nowhere else.
2. Create the runtime role with SQL, as the owner, on each branch:

   ```sql
   CREATE ROLE rentease_app LOGIN PASSWORD '<generated>' NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
   GRANT USAGE ON SCHEMA public TO rentease_app;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rentease_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rentease_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rentease_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO rentease_app;
   ```

   Generate the password with `openssl rand -base64 24` and store it only in Vercel's environment variables.
3. Put `rentease_app`'s **pooled** URL in `DATABASE_URL`.
4. Check it: `select rolsuper, rolbypassrls from pg_roles where rolname = 'rentease_app'` must return `f, f`.

Append-only tables (audit log, ledgers, comments) are protected by triggers, which apply to every role.

## First deployment

1. **Neon:** create the project with `production` and `staging` branches, and set up roles on each as above.
2. **Vercel:** create the project. For each environment set every variable in `.env.example`:
   - a different `BETTER_AUTH_SECRET` per environment (`openssl rand -base64 32`)
   - `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` set to the exact public https URL, with no trailing slash
   - `APP_ENV` set to `staging` or `production`
3. **Migrations:** run `pnpm db:migrate` as a CI step before deploying, with `DATABASE_URL_DIRECT` pointing at the owner role's direct URL. Never auto-push schema, and never run migrations when the app starts.
4. **WhatsApp OTP:** you need a verified business, a sender number and an approved **Authentication** template. Set `OTP_PROVIDER=whatsapp` and the `WHATSAPP_*` variables. Test the template with one real number on staging.
5. **Email:** add the Resend domain (SPF and DKIM), then set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `EMAIL_FROM`. This sends rent reminders, receipts and maintenance replies. Links in emails use `BETTER_AUTH_URL`.
6. **Background jobs:** create the Inngest app and set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`. Register `https://<domain>/api/inngest`. The daily job runs at 01:00 IST: it starts tenancies, creates invoices, prunes old rate-limit rows, then sends reminders. Each run is recorded in `job_runs` and shown on `/admin`.
7. **Platform admin:** once the founder has signed in, run `pnpm admin:grant +91XXXXXXXXXX` against production. It needs `DATABASE_URL` and is audited. Revoke with `--revoke`. See ADR-045.
8. **Secret check:** after `pnpm build`, run `pnpm check:bundle` with the deployment's environment loaded. It fails if any secret value appears in the browser bundle.
9. **Smoke test on staging:**
   - sign in by OTP and create an organization
   - add a property, a unit and a tenancy
   - record a payment and download the receipt PDF
   - open a report and download its CSV
   - invite a renter and claim the invitation from a second phone
   - open `/admin` as the platform admin, and as a normal user (it should show "Page not found")
   - check the response headers include `Content-Security-Policy`

## Every deployment

1. CI must pass: lint, typecheck, unit and integration tests (including the RLS and isolation suites), build, migrations and Playwright E2E.
2. Run migrations, then deploy. Migrations are forward-only and must keep the previous app version working until the deploy finishes (add, then use, then remove).
3. Watch `/admin` for failed jobs or failed emails after the next 01:00 IST run.

## Rollback

- **Application:** redeploy the previous Vercel build.
- **Database:** migrations are forward-only. Write a corrective migration rather than editing an applied one. For data loss, use Neon point-in-time restore into a new branch, check it, then switch.
- **Suspected breach:**
  - rotate `BETTER_AUTH_SECRET`, which signs everyone out
  - rotate the `rentease_app` password, provider keys and Inngest keys
  - review `audit_logs` (including `platform_admin` and `report.exported` actions)

## Not yet set up

- R2 bucket for uploads (no uploads exist yet)
- Sentry DSN
- custom domain and email domain
- online payment gateway (MVP-B; the `payments` table already refuses a duplicate `(provider, provider_event_id)`)

## CI

`.github/workflows/ci.yml`:

- starts Postgres as a bootstrap superuser
- creates the non-superuser `rentease` role and databases with `scripts/docker-init-test-db.sql`
- runs lint, typecheck, unit and integration tests, build, migrations, then Playwright E2E
