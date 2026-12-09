# Database

PostgreSQL 16 accessed through Drizzle ORM. Migrations live in `src/db/migrations` and are applied with `pnpm db:migrate` as a controlled step.

## Conventions

- Business-table primary keys are UUIDv7 (`newId()`): time-ordered and hard to guess. Better Auth tables use `gen_random_uuid()`.
- All timestamps are `timestamptz`. The generated auth schema is post-processed to use them.
- Money (from M4) is stored as `bigint` paise plus `char(3)` currency, with `CHECK >= 0` where it applies.
- Every organization-owned table has `organization_id` and indexes that start with it.
- Financial and history tables use `ON DELETE RESTRICT`.

## Tables (after M6)

| Table | Owner | Purpose |
|---|---|---|
| `user`, `session`, `account`, `verification`, `rate_limit` | Better Auth (generated) | Identity, sessions, credentials, OTP and verification tokens, per-IP rate limits |
| `organization`, `member`, `invitation` | Better Auth organization plugin (generated) | Workspaces, memberships (plus our `status` field), invitations |
| `organization_settings` | RentEase | One row per organization: owner name, city, state, contact, language, timezone, currency, financial-year start month, `is_demo`; M4 adds `landlord_pan` and `invoice_lead_days`; M5 adds `reminders_enabled`, `reminder_days_before` (smallint[], default {5,1,0}), `overdue_reminder_every_days`, `overdue_reminder_max` |
| `audit_logs` | RentEase | Append-only trail of important actions |
| `otp_send_attempts` | RentEase | HMAC of a phone number plus a timestamp, used for per-number OTP throttling. Rows are pruned after 24 hours. |
| `properties` | RentEase (M2) | Name, type, address (PIN, optional lat/lng), amenities, optional external owner, `status` active/archived |
| `property_units` | RentEase (M2) | Rooms, flats, shops: name, floor, configuration, area plus unit, furnishing, expected rent and usual deposit (**bigint paise**), status |
| `property_assignments` | RentEase (M2) | Which property-manager membership may work on which property |
| `member_invitations` | RentEase (M2) | Mobile-or-email invitations; token stored as SHA-256 only (ADR-015) |
| `renters` | RentEase (M3) | People who rent: name, mobile (unique per org among active), email, address, emergency contact with consent, verification status, communication preference. No ID numbers (ADR-023) |
| `tenancies` | RentEase (M3) | One agreement on one unit: status, start/end dates (`date`), billing period, first-period rule, due day, grace days, notice period, agreed deposit (paise), escalation, notice and cancellation fields |
| `tenancy_renters` | RentEase (M3) | Renters on a tenancy; exactly one primary |
| `tenancy_terms_history` | RentEase (M3) | Rent and maintenance charge (paise) effective from a date; append-only (ADR-022) |
| `tenancy_events` | RentEase (M3) | Tenancy timeline; append-only |
| `document_counters` | RentEase (M4) | Last invoice/receipt number per organization, type and financial year (ADR-027) |
| `rent_invoices` | RentEase (M4) | Rent, final and ad-hoc invoices: number, period, issue and due date, grace days, status (draft/open/partially_paid/paid/void), total and paid (paise), void reason |
| `invoice_line_items` | RentEase (M4) | Signed lines (rent, maintenance, charge, late fee, tax, discount, adjustment) with the calculation text; append-only |
| `payments` | RentEase (M4) | Money received: amount, method (cash, UPI, bank transfer, cheque, gateway, deposit, other), date, reference, idempotency key, status recorded/reversed |
| `payment_allocations` | RentEase (M4) | Money applied to an invoice from a payment or from credit; negative twins for reversals; append-only |
| `credit_transactions` | RentEase (M4) | Per-tenancy advance ledger: overpayment, applied, reversal, refund (ADR-028) |
| `payment_reversals` | RentEase (M4) | Who reversed a payment and why |
| `rent_receipts` | RentEase (M4) | One per payment, numbered, with a frozen jsonb snapshot; issued/cancelled (ADR-030) |
| `deposit_transactions` | RentEase (M4) | Signed deposit ledger per tenancy: received, deduction (with note), refund, adjustment (ADR-031) |
| `portal_invitations` | RentEase (M5) | One-time renter portal links: token SHA-256, status, 7-day expiry, who invited and who claimed (ADR-038) |
| `renter_user_links` | RentEase (M5) | Which login may see which renter record; revocable, never deleted (ADR-038) |
| `maintenance_tickets` | RentEase (M5) | Repair requests per unit (and tenancy when occupied): title, details, category, priority, status, raised by staff or renter, resolved/closed times |
| `maintenance_comments` | RentEase (M5) | Append-only thread: messages, internal notes, status changes (ADR-037) |
| `expenses` | RentEase (M5) | Money spent per property (optionally unit or maintenance request): category, amount (paise), date, payee, method, reference; void only (ADR-037) |
| `notifications` | RentEase (M5) | In-app items and emails to one staff user or renter, with delivery status, attempts and idempotency key (ADR-040) |
| `job_runs` | RentEase (M6) | One row per background job run: job, status, start/finish, summary counts, error (no customer data) |
| `action_rate_limits` | RentEase (M6) | Fixed-window counters keyed `name:internal-id`, pruned daily (ADR-046) |

M6 also adds `user.role`, `banned`, `ban_reason`, `ban_expires` and `session.impersonated_by` (Better Auth admin plugin, generated; impersonation is disabled), and `organization_settings.suspended_at` / `suspended_reason` (ADR-045).

## Constraints and indexes added beyond the generated schema

| Object | Purpose |
|---|---|
| Trigger `audit_logs_no_update_delete` / `audit_logs_no_truncate` | Blocks UPDATE, DELETE and TRUNCATE on `audit_logs` |
| `member_status_chk` | `status IN ('invited','active','suspended','removed')` |
| `member_org_user_uidx` | At most one membership per user per organization |
| `organization_settings_fy_month_chk`, `_currency_chk` | Valid financial-year start month and currency code |
| `audit_logs_org_created_idx`, `audit_logs_org_entity_idx` | Organization-scoped audit queries |
| `otp_send_attempts_phone_created_idx` | Throttle lookups |
| `member_org_id_uq` (M2) | Unique `(organization_id, id)` on `member`, so assignments can reference a member **in the same organization** |
| Composite FKs `(organization_id, property_id)` and `(organization_id, member_id)` | A unit or assignment can never point at another organization's property or member |
| `properties_org_name_uidx`, `property_units_property_name_uidx` | Case-insensitive unique names per organization and per property |
| `properties_pin_chk`, lat/lng range, `archived ⇔ archived_at` | Data sanity |
| `property_units` amount ≥ 0, area > 0, area ⇔ area unit | Money and area sanity |
| `property_units_org_property_id_uq` (M3) | Target of the tenancy → unit composite FK, so a tenancy's property and unit always agree |
| `tenancies_no_overlap_excl` (M3) | `EXCLUDE USING gist (unit_id WITH =, daterange(start_date, end_date, '[]') WITH &&)` while pending approval, scheduled, active or notice given (ADR-021) |
| `tenancy_terms_guard`, `tenancy_events` append-only triggers (M3) | Terms: no UPDATE, DELETE only on drafts. Events: no UPDATE or DELETE |
| `renters_org_phone_active_uidx`, renter phone and consent checks (M3) | One active renter per mobile per organization; emergency contact needs consent |
| `tenancy_renters` one-primary partial unique index, `tenancy_terms_history (tenancy_id, effective_from)` unique, rent > 0 (M3) | Data sanity |
| `0007_billing_integrity` triggers (M4) | Append-only ledgers; no delete on invoices, payments and receipts; status-only updates; deferred checks that invoice totals and paid amounts match their rows, payments are fully accounted for, and credit and deposit balances never go negative (ADR-026) |
| `rent_invoices_tenancy_period_uidx` (M4) | One live rent invoice per tenancy and period (`WHERE status <> 'void' AND kind = 'rent'`) |
| `rent_invoices` / `rent_receipts` unique `(organization_id, number)`, `payments` unique `(organization_id, idempotency_key)` and `(provider, provider_event_id)` (M4) | Numbering and idempotency |
| Billing checks (M4) | Status agrees with paid amount; paid ≤ total; void ⇔ reason; allocation source is payment XOR credit; negative ⇔ reverses another; deposit deduction needs a note; PAN format; lead days 0–28 |
| `0009_operations_integrity` triggers (M5) | Maintenance comments append-only, tickets and expenses never deleted, `expenses_guard` (only voiding, once), `notifications_guard` (content immutable, no delete), `renter_user_links_guard` (revoke only) |
| `renter_user_links_renter_live_uidx`, `portal_invitations` unique token and one pending per renter (M5) | One live login per renter record; one live link |
| Composite FKs on tickets and expenses `(organization_id, property_id, unit_id)` (M5) | A ticket or expense can't point at another organization's unit, or a unit of another property |
| `notifications` unique `(organization_id, idempotency_key)`, recipient user XOR renter, email needs an address (M5) | Idempotent reminders and receipts |
| M5 checks | Ticket title 3–120 chars, resolved/closed timestamps agree with status, renter-raised tickets need a tenancy, renter comments can't be internal; expense amount > 0 and INR, void ⇔ reason and time; reminder days 0–15 (at most 5), overdue interval 1–30, max 0–10 |
| `0010_row_level_security` (M6) | `app_org_visible(org)` and an `org_isolation` policy, **enabled and forced**, on every RentEase table with `organization_id` (ADR-043) |
| `organization_settings_suspension_chk`, `user_platform_role_chk` (M6) | Suspended ⇔ reason; platform role is `user` or `admin` |
| `member_invitations` contact XOR, role check, partial unique pending email and pending phone per org | One live invitation per person |

## ERD (M5)

```
user 1─* session            (session.active_organization_id → organization, no FK)
user 1─* account
user 1─* member *─1 organization 1─1 organization_settings
organization 1─* invitation *─1 user (inviter)
organization 1─* audit_logs *─1 user (actor, nullable)
organization 1─* properties 1─* property_units
properties 1─* property_assignments *─1 member (property managers)
organization 1─* member_invitations
organization 1─* renters
property_units 1─* tenancies 1─* tenancy_renters *─1 renters
tenancies 1─* tenancy_terms_history
tenancies 1─* tenancy_events
tenancies 1─* rent_invoices 1─* invoice_line_items
tenancies 1─* payments 1─1 rent_receipts
payments 1─* payment_allocations *─1 rent_invoices
credit_transactions 1─* payment_allocations   (credit applied)
tenancies 1─* credit_transactions, deposit_transactions
payments 0─1 payment_reversals
organization 1─* document_counters
renters 1─* portal_invitations, renter_user_links *─1 user
property_units 1─* maintenance_tickets 1─* maintenance_comments   (tickets *─0..1 tenancies)
properties 1─* expenses *─0..1 property_units, maintenance_tickets
notifications *─1 user | renters   (one recipient)
```

## Planned (see APPROACH.md §6)

Documents and payment-gateway events (see APPROACH.md §6). The separate `security_deposits` table was dropped (ADR-031).
