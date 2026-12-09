# Deployment

Not deployed yet: no Neon or Vercel accounts exist (owner decision D6). This is the plan.

## Environments

| | Database | `APP_ENV` | OTP / email |
|---|---|---|---|
| Local | Docker or local Postgres | `development` | console |
| CI | Postgres service container | `test` | console |
| Staging | Neon branch `staging` | `staging` | WhatsApp / Resend |
| Production | Neon `main` | `production` | WhatsApp / Resend |

## Steps when accounts exist

1. Create a Neon project with `production` and `staging` branches. Copy each branch's **pooled** URL into `DATABASE_URL` and its **direct** URL into `DATABASE_URL_DIRECT`.
2. Create a Vercel project and set environment variables per environment from `.env.example`. Use a different `BETTER_AUTH_SECRET` for each, and set `BETTER_AUTH_URL` to the exact public https URL.
3. Run migrations as a controlled CI step before deploying: `pnpm db:migrate` against the direct URL. Never auto-push schema.
4. Set up the WhatsApp Business Cloud API: verified business, sender number, approved **Authentication** template. Set `OTP_PROVIDER=whatsapp` and the `WHATSAPP_*` variables. Test the template with one real number in staging.
5. Add the Resend domain (SPF and DKIM), then set `EMAIL_PROVIDER=resend`. From M5 this also sends rent reminders, receipts and maintenance replies to renters; links in those emails use `BETTER_AUTH_URL`. The daily Inngest job sends reminders after creating invoices (ADR-039).
6. Later milestones: R2 bucket (private), Inngest app keys, Sentry DSN, security headers, custom domain.

## Rollback

Application: redeploy the previous Vercel build. Database: migrations are forward-only; recover with Neon point-in-time restore or a branch. Write a corrective migration rather than editing applied ones.

## CI

`.github/workflows/ci.yml` runs lint, typecheck, unit and integration tests, build, migrations, then Playwright E2E, against a Postgres service.
