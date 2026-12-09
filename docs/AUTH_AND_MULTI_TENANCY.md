# Authentication and multi-tenancy

## Authentication (Better Auth 1.7.30)

| Method | Details |
|---|---|
| **Mobile + WhatsApp OTP** (primary) | Phone-number plugin. Only valid Indian mobile numbers in E.164 form are accepted. Codes are 6 digits, expire after 5 minutes and allow 3 attempts. The first successful verification creates the account, with a placeholder email `<digits>@phone.rentease.invalid` that is never emailed. |
| Email + password (secondary) | Email verification is required. Passwords are at least 8 characters. Resetting a password revokes all other sessions. |
| Sessions | HTTP-only cookies; secure cookies whenever the base URL is https. Sessions last 30 days and are refreshed daily on use; `freshAge` is 15 minutes. Users can sign out of the current device or all devices. |
| CSRF | Better Auth's origin check. `BETTER_AUTH_URL` must match the URL the browser uses. |

### OTP delivery and throttling

- `OtpSender` adapter (`src/server/integrations/otp`): `console` for development (refused in staging and production) and `whatsapp` (Meta Cloud API authentication template, **not yet tested against a live account**).
- Per-number throttle (`otp-throttle.ts`): at most one send every 30 seconds and five per hour. Numbers are stored as HMACs.
- Per-IP limits from Better Auth stay loose on purpose (30 sends per 10 minutes) because many Indian mobile users share carrier-grade NAT IPs.
- Email sign-in: 5 attempts per minute. Sign-up and password reset are also limited.

Known limitation: Better Auth stores the OTP in plaintext in `verification.value` until it expires or is used. That is the library's design; the code lives for at most 5 minutes and allows 3 attempts.

## Organizations

- Better Auth's organization plugin provides the `organization`, `member` and `invitation` tables, `activeOrganizationId` on the session, and `set-active`.
- Organizations are **created only by our service** (`features/organizations/service.ts`). One transaction writes the organization, the owner membership, the settings row and the audit event. Better Auth's create, update, delete, invitation and member-mutation HTTP endpoints are disabled (`disabledPaths`). Invitations are our own `member_invitations` (M2, ADR-015): mobile or email, hashed single-use token, 7-day expiry, and acceptance only by the matching verified contact.
- `member.status` (`invited | active | suspended | removed`) is an extra field. Only `active` grants access.

## Authorization

- Roles and permissions are defined once in `src/server/permissions/roles.ts` with Better Auth's `createAccessControl`. The same definitions feed Better Auth and our `requirePermission`.
- Roles: `owner`, `admin` (cannot delete the organization), `property_manager` (sees only properties assigned in `property_assignments`; enforced in every query by `propertyScopeCondition`), `accountant` (financial access, no `renter:read_documents`). Unknown roles grant nothing.
- Entry points:
  - `requireOrgContext(permission?)` for Server Actions and Route Handlers
  - `requirePageOrgContext()` for pages; it redirects
  - `resolveOrgContext(db, {userId, organizationId}, permission?)`, the pure database function underneath, used directly by tests
- Users without access get one generic error (`AccessDeniedError`) whether the organization exists or not, so nothing leaks about other organizations.
- `proxy.ts` only does an optimistic redirect based on the session cookie. It is **not** a security boundary.

## Isolation strategy (APPROACH.md §5)

1. The organization context comes from the server-side session and the membership row. Request input is never trusted for this.
2. Organization-scoped services take an `OrgContext` (done in M2).
3. Composite `(organization_id, id)` foreign keys on child tables (M2: units → properties, assignments → properties and members; M3: tenancies → units and properties, tenancy renters, terms and events → tenancies and renters; M4: invoices, lines, payments, allocations, credit, receipts and deposit transactions → tenancies, invoices and payments in the same organization; M5: maintenance tickets and expenses → units of the same property, comments → tickets, portal links and invitations → renters).
4. PostgreSQL row-level security as defence in depth (M6, ADR-043).
   - Every RentEase table with `organization_id` has a forced `org_isolation` policy.
   - Staff write paths run in `orgTx(dbx, ctx, fn)`, which sets the transaction-local `app.organization_id`. Inside it, other organizations' rows are invisible and writes into them fail.
   - Without the setting (system jobs, sign-in, portal, reads outside a transaction) the policy allows the row, and the application filters apply alone.
   - The runtime database role must not be a superuser or have `BYPASSRLS` (see DEPLOYMENT.md).
5. Suspended organizations (M6): `resolveOrgContext` refuses an organization that a platform admin has suspended. Its members are sent to the organization chooser, which shows it as suspended.

## Platform administration (M6)

- A platform admin is a user with `user.role = 'admin'`. The role is set only by `pnpm admin:grant <mobile> [--revoke]`, which is audited.
- `requirePlatformAdmin()` (actions) and `requirePagePlatformAdmin()` (pages) guard the `/admin` area. Everyone else gets a plain 404.
- Admins see counts, statuses and masked identifiers, never customer records. Suspending or reactivating an organization or a login needs a reason and is audited as `platform_admin` (ADR-045).
- Better Auth's admin endpoints, including impersonation, are disabled. Its sign-in hook blocks suspended logins, and suspending a login deletes its sessions.

## Billing records

Invoices, payments, receipts and deposits (M4) carry `organization_id` and `property_id`; every query is scoped by the organization and, for property managers, by their assigned properties. A foreign or out-of-scope invoice, payment or receipt (including the receipt PDF) gives the same not-found result as a missing one. The isolation suite covers each of them.

## Renters

Renter records (M3) are organization data, scoped like everything else; property managers see those they created or who rent in their assigned properties (`renterScopeCondition`). Renters themselves are not organization members. They get access through `renter_user_links` and a claim flow (M5).

## Renter portal (M5)

- A landlord creates a one-time link for a renter (`portal_invitations`, token stored as SHA-256, 7 days, one pending per renter). The renter signs in with the WhatsApp OTP; claiming requires the signed-in user's **verified mobile to equal the renter's mobile** (ADR-038).
- The portal never uses `activeOrganizationId`. `requireRenterContext()` / `requirePageRenterContext()` load the user's live `renter_user_links` (organization + renter pairs) from the session user, and every portal query adds `renterTenancyCondition`: the row's tenancy must have one of those (organization, renter) pairs on it and be scheduled, active, notice given, moved out or expired. Drafts and cancelled tenancies stay hidden; draft invoices and internal maintenance notes are never returned.
- A record outside the renter's links (another renter's invoice, another organization's receipt, a random id) gives the same not-found as a missing one, for pages and for the receipt PDF route.
- Revoking access takes effect on the next request; the link row is kept for history and can't be repointed.
- Renters can change only their email and contact preference. The same person can rent from several organizations with one login.
