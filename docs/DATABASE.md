# Database

PostgreSQL 16 accessed through Drizzle ORM. Migrations live in `src/db/migrations` and are applied with `pnpm db:migrate` as a controlled step.

## Conventions

- Business-table primary keys are UUIDv7 (`newId()`): time-ordered and hard to guess. Better Auth tables use `gen_random_uuid()`.
- All timestamps are `timestamptz`. The generated auth schema is post-processed to use them.
- Money (from M4) is stored as `bigint` paise plus `char(3)` currency, with `CHECK >= 0` where it applies.
- Every organization-owned table has `organization_id` and indexes that start with it.
- Financial and history tables use `ON DELETE RESTRICT`.

## Tables (after M2)

| Table | Owner | Purpose |
|---|---|---|
| `user`, `session`, `account`, `verification`, `rate_limit` | Better Auth (generated) | Identity, sessions, credentials, OTP and verification tokens, per-IP rate limits |
| `organization`, `member`, `invitation` | Better Auth organization plugin (generated) | Workspaces, memberships (plus our `status` field), invitations |
| `organization_settings` | RentEase | One row per organization: owner name, city, state, contact, language, timezone, currency, financial-year start month, `is_demo` |
| `audit_logs` | RentEase | Append-only trail of important actions |
| `otp_send_attempts` | RentEase | HMAC of a phone number plus a timestamp, used for per-number OTP throttling. Rows are pruned after 24 hours. |
| `properties` | RentEase (M2) | Name, type, address (PIN, optional lat/lng), amenities, optional external owner, `status` active/archived |
| `property_units` | RentEase (M2) | Rooms, flats, shops: name, floor, configuration, area plus unit, furnishing, expected rent and usual deposit (**bigint paise**), status |
| `property_assignments` | RentEase (M2) | Which property-manager membership may work on which property |
| `member_invitations` | RentEase (M2) | Mobile-or-email invitations; token stored as SHA-256 only (ADR-015) |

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
| `member_invitations` contact XOR, role check, partial unique pending email and pending phone per org | One live invitation per person |

## ERD (M2)

```
user 1─* session            (session.active_organization_id → organization, no FK)
user 1─* account
user 1─* member *─1 organization 1─1 organization_settings
organization 1─* invitation *─1 user (inviter)
organization 1─* audit_logs *─1 user (actor, nullable)
organization 1─* properties 1─* property_units
properties 1─* property_assignments *─1 member (property managers)
organization 1─* member_invitations
```

## Planned (see APPROACH.md §6)

`property_assignments`, `properties`, `property_units`, `renters`, `tenancies` (with a `btree_gist` exclusion constraint against overlapping tenancies), `tenancy_renters`, `tenancy_terms_history`, `rent_invoices` (with a partial unique index that excludes voided invoices), `payments`, `payment_allocations`, `document_counters`, deposits, expenses and maintenance.
