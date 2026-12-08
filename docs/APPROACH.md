# RentEase — Implementation Approach

**Status:** Approved baseline · M1 complete (see `docs/milestones/M1.md`) · **Date:** 08 Dec 2026

> Decisions made during implementation are recorded in `docs/DECISIONS.md` (ADR-004 to ADR-014). Where this file and DECISIONS.md differ, DECISIONS.md wins.
**Source of truth:** `rentease_rental_management_manifest.md` (the manifest).
This document records how we will build it, the decisions made with the
project owner, and every place we deviate from or clarify the manifest.

---

## 1. Decisions confirmed with the project owner

| # | Topic | Decision |
|---|-------|----------|
| D1 | Primary login | **Mobile number + OTP delivered on WhatsApp.** Email + password kept as a secondary method (staff, platform admins, users without WhatsApp). SMS OTP fallback added later, after DLT registration. |
| D2 | Background jobs | **Inngest** (free tier is enough for the pilot; local dev server needs no account; first-class Next.js support). |
| D3 | Email | **Resend**, behind an `EmailProvider` adapter. |
| D4 | File storage | **Cloudflare R2** (S3-compatible, no egress fees), behind a `StorageProvider` adapter. |
| D5 | MVP scope | Minimal **security deposit ledger** and minimal **maintenance tickets** move into the MVP. |
| D6 | Hosting / DB accounts | None yet. **Develop locally with Docker PostgreSQL**; move to Neon + Vercel when staging is needed. |
| D7 | Language | **English only for now.** No i18n library in MVP; UI strings kept in one place per feature so Hindi can be added without a rewrite. (Deviation from manifest §4 Phase 1 #15 — see §13.) |

---

## 2. Login with WhatsApp OTP

### Is it possible? Yes.

The WhatsApp Business Platform (Cloud API) has a dedicated **Authentication**
message-template category built for one-time passwords, with a "copy code"
button. It is widely used in India, and it is **not covered by TRAI DLT
registration** (which applies to SMS), so it is faster to get live than SMS OTP.

### How it fits the stack

- Better Auth's **phone-number plugin** generates, stores (hashed, with expiry
  and attempt limits) and verifies the OTP. It exposes a "send OTP" callback
  where *we* decide the delivery channel. We plug WhatsApp in there.
  → We never build our own OTP storage, satisfying manifest §3.3.
- A `OtpSender` adapter with implementations:
  - `ConsoleOtpSender` — local development only; prints the code to the server log. Refuses to run in production.
  - `WhatsAppOtpSender` — Meta Cloud API directly, or an Indian BSP (MSG91, Gupshup, Interakt). **Recommendation: MSG91**, because one account later also gives SMS OTP fallback and DLT help.
  - `SmsOtpSender` — later, after DLT approval.
- Exact Better Auth plugin options (e.g. how users without email are handled)
  will be confirmed against the current official docs at implementation time
  and pinned. We will not guess APIs.

### Flow

1. User enters a 10-digit Indian mobile number → normalised to E.164 (`+91XXXXXXXXXX`).
2. Rate limit check (per number and per IP).
3. Better Auth creates the OTP → our callback sends it via WhatsApp.
4. User enters the 6-digit code → session created (HTTP-only, SameSite cookie).
5. New user → asked for name → create organization (landlord) **or** continue to the renter portal via an invite link.

### What you need to arrange (owner action items)

| Item | Why | Typical lead time |
|------|-----|-------------------|
| Meta Business account + **business verification** | Required to send WhatsApp business messages | Days to ~2 weeks |
| A dedicated phone number not already on a WhatsApp app | Becomes the sender number | Immediate |
| Approved **Authentication template** | Required for OTP messages | Usually hours to a day |
| BSP account (e.g. MSG91) *or* direct Meta Cloud API | Sending | Same day |
| (Later) DLT registration for SMS | SMS fallback | 1–3 weeks |

Cost: Meta charges per authentication message, in India currently a fraction
of a rupee each; check the current Meta/BSP rate card before launch.
**Development does not wait for any of this** — the console sender is used
locally until the account is ready.

### Risks and mitigations

- *User has no WhatsApp* → email/password fallback now; SMS fallback later.
- *OTP abuse / cost drain* → per-number and per-IP rate limits, resend cooldown, max attempts, optional CAPTCHA on repeated failures.
- *Meta account delays* → does not block development; only blocks pilot launch.

---

## 3. Scope

### MVP-A — Landlord core (build first, pilot with 3–5 landlords)

1. Sign-in (WhatsApp OTP + email/password), create organization, switch organization.
2. Properties and units.
3. Renters directory.
4. Tenancies: draft → active, renewal, notice, move-out.
5. Monthly invoice generation (Inngest job, idempotent).
6. Offline payments (cash, bank transfer, external UPI, cheque), partial payments, advance/credit.
7. Receipts (view, print, PDF).
8. **Minimal deposit ledger** (received, deduction, refund) used in move-out.
9. Landlord dashboard.
10. "Send on WhatsApp" share button (`wa.me` link, sent from landlord's own phone — no API cost).
11. Audit log.
12. Cross-organization isolation tests.

### MVP-B — Complete Phase 1

13. Renter portal (invoices, receipts, payment history, tenancy summary, raise maintenance request).
14. **Minimal maintenance tickets** (open → in progress → resolved, comments; no vendors/work orders).
15. Email reminders + in-app notifications + notification history.
16. Expenses.
17. Reports + CSV export.
18. Team invitations and roles (admin, property manager, accountant) with property assignments.
19. Platform admin overview.

### Still Phase 2+ (not built)

Agreement templates and storage, utility bills and meter readings, WhatsApp API
reminders, inspections/inventory, Hindi, payment gateway, marketplace, brokers,
subscriptions. Renter-portal screens for agreements/utilities show a
"coming soon" state.

---

## 4. Architecture

### Stack (versions pinned at Milestone 1 from current official docs)

| Layer | Choice |
|-------|--------|
| App | Next.js (App Router), TypeScript strict, Node.js runtime |
| UI | React, Tailwind CSS, shadcn/ui |
| DB | PostgreSQL 16 — local Docker now, Neon later |
| ORM | Drizzle ORM + Drizzle Kit (checked-in SQL migrations) |
| Auth | Better Auth + organization plugin + phone-number plugin (+ admin plugin for platform admin) |
| Validation / forms | Zod, React Hook Form |
| Jobs | Inngest |
| Email | Resend (adapter) |
| Storage | Cloudflare R2 (adapter, S3 API) |
| PDF | Server-side rendering (library chosen in Milestone 4) |
| Tests | Vitest (unit + DB integration), Playwright (E2E, mobile + desktop) |

### Database driver decision (clarifies manifest §2)

Neon's HTTP driver cannot run the multi-statement transactions this product
depends on, and Neon's WebSocket driver needs an extra proxy to talk to a local
Postgres. We will use **`node-postgres` (`pg` Pool) through Drizzle in every
environment**:

- Local: Docker Postgres.
- Staging/production: Neon **pooled** connection string (`DATABASE_URL`), Node runtime.
- Migrations: Neon **direct** connection string (`DATABASE_URL_DIRECT`).

This keeps one code path, supports full interactive transactions, and is a
documented Neon connection method. Revisit only if we need the Edge runtime.

### Local development services (`docker-compose.yml`)

| Service | Purpose |
|---------|---------|
| `postgres` | Application database (+ a separate test database) |
| `minio` | S3-compatible stand-in for R2 |
| `mailpit` | Catches outgoing email locally |
| Inngest dev server | Runs scheduled/queued jobs locally (`npx inngest-cli dev`) |
| OTP | Console sender (code printed in server log) |

### Code layout

Follows manifest §8. Each feature folder (`src/features/<name>/`) contains:
`schema.ts` (Zod), `service.ts` (domain logic, transactions),
`repository.ts` (Drizzle queries, always org-scoped), `actions.ts`
(Server Actions), `permissions.ts`, `components/`, `*.test.ts`.
Route Handlers in `src/app/api/v1` call the same `service.ts` functions.

---

## 5. Multi-tenancy and authorization

### Request context

Every server action / route handler starts with one call:

```ts
const ctx = await requireOrgContext("payments:record");
// ctx = { userId, organizationId, role, memberId, assignedPropertyIds | "all" }
```

It: (1) verifies the session, (2) resolves the active organization from the
**server-side session**, never from the request body, (3) checks the membership
is `active`, (4) checks the permission, (5) loads property assignments for
property managers. Failure returns a uniform "not found / not allowed" response
that does not reveal whether a record exists in another organization.

### Enforcement layers

1. **Scoped repositories (mandatory):** repository functions require `ctx` and
   always add `organization_id = ctx.organizationId`. No repository function
   accepts a bare ID.
2. **Reference ownership checks:** every referenced ID (unit, renter, invoice…)
   is loaded through a scoped repository before use.
3. **Database constraints:** composite foreign keys `(organization_id, id)` on
   child tables so a row can never point at another organization's parent.
4. **Row-Level Security (Milestone 6, defence in depth):** policies on
   `current_setting('app.organization_id')`, set with `set_config(..., true)`
   inside each transaction only, so pooled connections cannot leak context.

### Roles

| Role | Mechanism |
|------|-----------|
| Owner, Admin, Property manager, Accountant | Better Auth organization roles with a custom access-control map; permissions as `resource:action` strings checked by `requirePermission()` |
| Property manager scope | `property_assignments` table (new — not in manifest) |
| Renter | **Not an organization member.** Access via `renter_user_links` only; separate `requireRenterContext()` |
| Platform admin | Better Auth admin role; customer data access only through time-limited, reason-coded, audited elevation (MVP-B) |

### Renter claim flow

1. Landlord adds renter with mobile number and creates a tenancy.
2. Landlord taps "Invite to portal" → one-time token (hashed, 7-day expiry), shared via `wa.me` link or email.
3. Renter opens the link, logs in with WhatsApp OTP.
4. Link is created **only if** the token is valid and unused **and** the verified phone number equals the renter record's mobile number.
5. Event written to audit log.

---

## 6. Data model decisions

- **IDs:** UUIDv7 primary keys (time-ordered, non-guessable). Human-facing numbers (`INV/2026-27/000042`) are separate.
- **Money:** `bigint` paise + `currency char(3)` default `INR`; `CHECK (amount >= 0)` where applicable. One `Money` utility in `src/lib/money`.
- **Dates:** `date` for business dates (billing periods, due dates); `timestamptz` (UTC) for events. "Today" is always computed in `Asia/Kolkata`.
- **Renter tables (simplified from manifest):** `renters` (org-scoped record), `renter_user_links` (login ↔ renter), `tenancy_renters` (with `is_primary`). `renter_profiles` dropped.
- **Added tables:** `property_assignments`, `document_counters`, `renter_credits` (or a credit ledger — finalised in Milestone 4), `portal_invitations`.
- **MVP subset of manifest tables:** organizations/auth tables (Better Auth-managed), `organization_settings`, `properties`, `property_units`, `property_images`, `renters`, `tenancies`, `tenancy_renters`, `tenancy_terms_history`, `tenancy_events`, `rent_invoices`, `invoice_line_items`, `payments`, `payment_allocations`, `payment_reversals`, `rent_receipts`, `security_deposits`, `deposit_transactions`, `expenses`, `maintenance_tickets`, `maintenance_comments`, `notifications`, `notification_preferences`, `audit_logs`.

### Key constraints

| Rule | Implementation |
|------|---------------|
| No overlapping tenancies per unit | `btree_gist` exclusion constraint on `(unit_id, daterange(start_date, end_date))` where status in `scheduled, active, notice_given`; open-ended tenancies use an unbounded upper end |
| One invoice per tenancy per period | Partial unique index `(tenancy_id, period_start) WHERE status <> 'void'` (allows void-and-reissue) |
| Unique receipt/invoice numbers | Unique `(organization_id, number)`; numbers from `document_counters` via `UPDATE … RETURNING` inside the posting transaction |
| Idempotent webhooks (later) | Unique `(provider, provider_event_id)` |
| Financial history immutable | No UPDATE of amounts on posted rows; corrections via reversal/adjustment rows; history tables `ON DELETE RESTRICT` |
| Audit log append-only | App DB role has `INSERT, SELECT` only on `audit_logs` |
| Cross-org references impossible | Composite FKs on `(organization_id, parent_id)` |

ERD and data dictionary go in `docs/DATABASE.md` (Milestone 1, updated each milestone).

---

## 7. Billing rules (defaults — configurable per tenancy where noted)

| Rule | Default |
|------|---------|
| Billing period | Calendar month (option: anniversary period from start date) |
| Due day | Tenancy setting, default 5; if the month is shorter, clamp to last day of month |
| Mid-month start | Prorated: `rent × days occupied ÷ days in that month`, rounded half-up to the paisa; option to charge full month or skip. Calculation shown on the invoice |
| Rent changes | New row in `tenancy_terms_history` with effective date; invoices use the terms effective on `period_start` |
| Escalation | Recorded as a rule; applied at renewal with the new rent pre-filled for confirmation (no silent auto-increase) |
| Late fee | Off by default; never auto-applied unless configured on the tenancy |
| Invoice status (stored) | `draft, open, partially_paid, paid, void` |
| Overdue | **Derived**, not stored: `balance > 0 AND today_IST > due_date + grace_days` |
| Paid / balance | Computed from allocations in the same transaction as each allocation; DB check `amount_paid <= total` |
| Overpayment / advance | Unallocated remainder becomes renter credit, applied to the next invoice (explicit allocation record) |
| Numbering | Per organization per Indian financial year (Apr–Mar): `INV/2026-27/000001`, `RCPT/2026-27/000001` |

Invoice generation job (Inngest cron, daily ~01:00 IST): find active tenancies
whose next period starts within the configured lead time → insert invoice with
`ON CONFLICT DO NOTHING` → safe to run any number of times.

---

## 8. Payments, receipts, deposits, maintenance

- **Payments:** method (cash, bank/NEFT/IMPS, UPI outside app, cheque, other), paid date, reference/UTR, labelled "Recorded manually by <user> at <time>". One transaction: payment → allocations → invoice totals → receipt number → audit event. Corrections are reversals.
- **Receipts:** state full vs partial payment, billing period, method, reference; optional **landlord PAN** (organization setting) for renters' HRA claims. PDF rendered server-side; regenerating never changes payment data.
- **Deposit ledger (minimal):** `security_deposits` (agreed amount per tenancy) + `deposit_transactions` (`received, deduction, refund, adjustment`). Balance held = sum. Shown on dashboard as a liability, never as income.
- **Move-out:** notice → final invoice → deductions with notes → refund recorded → tenancy `moved_out` → unit vacant. All in one guarded workflow; prior records untouched.
- **Maintenance (minimal):** ticket (unit, title, description, priority, status `open, in_progress, resolved, closed`), comments, optional photo. Renters can raise and comment on tickets for their own tenancy.

---

## 9. Notifications

| Channel | MVP | Notes |
|---------|-----|-------|
| In-app | Yes | Notification records + bell |
| Email (Resend) | Yes | Reminders, receipts, invitations |
| WhatsApp share (`wa.me`) | Yes | Landlord sends pre-filled message from own phone; zero cost, no templates |
| WhatsApp API | OTP only | Reminder templates (utility category) in Phase 2 — easy once the Meta account exists for OTP |
| SMS | No | After DLT |

Reminder schedule (organization setting): 5 days before, 1 day before, due
date, then every 7 days overdue (max 3). Inngest step functions with an
idempotency key `(invoice_id, reminder_type, channel, date)` prevent duplicates.

---

## 10. India-specific notes

- Mobile numbers stored E.164; PIN codes validated as 6 digits; display `₹10,000` and `08 Dec 2026`.
- No Aadhaar or identity documents collected in MVP.
- GST (commercial rent) and TDS not calculated in MVP; invoice line items support a `tax` line type so no schema change is needed later. Confirm treatment with a CA.
- Renewal is a one-click flow because 11-month agreements make it frequent.
- No legal advice or "verified tenant" claims in the UI.

---

## 11. Milestones

Each milestone ends with: lint, typecheck, tests and build run and reported
honestly; files changed listed; migrations explained; docs updated.

| # | Deliverable | Exit criteria |
|---|------------|---------------|
| M1 | Repo, docker-compose, Next.js + Tailwind + shadcn, Drizzle + migrations, env validation, Better Auth (email/password + phone OTP with console sender), create/switch organization, `requireOrgContext`, audit log, docs skeleton | Can sign up by phone, create an org, switch orgs; isolation test harness in place |
| M2 | Roles + permissions map, property assignments, properties & units (CRUD, archive, occupancy) | Cross-org tests for properties/units pass |
| M3 | Renters, tenancies (draft, activate, renew, notice), terms history, overlap constraint | Concurrency test: two simultaneous overlapping tenancies → one fails |
| M4 | Invoices + Inngest generation job, payments, allocations, credits, reversals, receipts + PDF, deposit ledger, move-out | Idempotency, partial/multiple payment, numbering and move-out tests pass |
| M5 | Dashboard, `wa.me` sharing, renter portal + claim flow, maintenance, email/in-app reminders, expenses | Renter can see only own tenancy (tested); E2E landlord + renter journeys on mobile viewport |
| M6 | Reports + CSV, team invitations, platform admin overview, RLS, security hardening, rate limits, seed data, deployment docs | All manifest §13.2 acceptance criteria pass |

**Pilot checkpoint after M4/M5:** MVP-A in front of 3–5 Darbhanga landlords
before finishing M6. Meta/WhatsApp account should be ready by then.

---

## 12. Testing strategy

- **Unit (Vitest):** money, IST dates, proration, due-day clamping, period calculation, numbering format.
- **Integration (Vitest + real Postgres test DB):** constraints, transactions, overlap exclusion, duplicate invoice generation, payment allocation, reversal, audit immutability.
- **Isolation suite (release blocker):** for every resource, two orgs + a renter; assert read/update/delete/list across boundaries returns "not found" with no data leak.
- **E2E (Playwright):** landlord journey (onboard → property → tenancy → invoice → payment → receipt), renter journey (invite → login → view invoice → download receipt → raise ticket); run at 360×800 and desktop.
- **Accessibility:** axe checks on key screens.

---

## 13. Deviations from the manifest (also recorded in `docs/DECISIONS.md`)

| Manifest | Change | Reason |
|----------|--------|--------|
| Deposit ledger, maintenance = Phase 2 | Minimal versions in MVP | Required by MVP move-out, dashboard, renter portal (owner approved) |
| Hindi-ready localization in Phase 1 | Deferred; strings centralised per feature | Owner decision |
| Mobile OTP "can be added" | Primary login via WhatsApp OTP | Pilot users are phone-first (owner approved) |
| Neon serverless-compatible driver | `node-postgres` against Neon pooled URL | Interactive transactions + identical local/prod code path |
| `renter_profiles` table | Dropped | Duplicates `renters` + `renter_user_links` |
| — | Added `property_assignments`, `document_counters`, renter credit, `portal_invitations` | Needed for acceptance criteria #3, numbering, advance payments, claim flow |
| Invoice status `overdue` | Derived at read time | Avoids drift from date-driven state changes |
| Unique invoice per tenancy+period | Partial unique index excluding `void` | Allows documented void-and-reissue |
| Phase 1 split | MVP-A then MVP-B | Earlier real-user feedback |

---

## 14. Open items (non-blocking, defaults assumed)

| Item | Default until decided |
|------|----------------------|
| WhatsApp provider | MSG91 (direct Meta Cloud API also fine) |
| PDF library | Chosen in M4 after a quick comparison on bundle size and Devanagari font support |
| Error monitoring | Sentry free tier when staging is created |
| Rate limiting store | Postgres-backed locally; Upstash Redis or equivalent on Vercel |
| Reminder schedule defaults | As in §9 |
| Financial year | April–March |
