# RentEase --- Rental Management Platform

## Product, Architecture and Development Manifest

**Document type:** AI-development specification / project manifest\
**Target market:** Tier-2 and Tier-3 cities in India\
**Primary users:** Landlords, tenants, property managers, rental agents
and platform administrators\
**Initial pilot:** Darbhanga, Bihar; designed for expansion across
India\
**Status:** Baseline product requirements --- implementation agents must
preserve the requirements and document any proposed deviations.

------------------------------------------------------------------------

# 1. Mission and product definition

Build a production-minded, mobile-first rental property management SaaS
for Indian landlords and tenants. The product must manage the rental
lifecycle from property/unit onboarding through tenant onboarding,
tenancy, rent billing and collection, reminders, maintenance, agreement
tracking, deposit settlement and move-out.

The first release is a **rental management product**, not a public
property marketplace. Design the domain so property discovery/listings
and broker lead management can be added later without restructuring core
tenancy and billing data.

The product must work for an individual landlord with one unit and for a
property-management business managing multiple owners and many
properties.

## Product principles

1.  **Simple for non-technical users:** short forms, clear language,
    obvious actions and helpful empty states.
2.  **Mobile-first:** responsive on low- to mid-range Android devices
    and desktop browsers.
3.  **India-first:** INR, Indian mobile numbers, PIN codes, UPI
    references, cash/bank-transfer recording, Indian date conventions
    and state-configurable rental workflows.
4.  **WhatsApp-friendly:** reminders and updates should be designed for
    approved WhatsApp Business messaging, with SMS/email/in-app
    fallbacks.
5.  **Offline payment support:** record cash, bank transfer and
    externally received UPI payments without pretending the app
    processed the money.
6.  **Correct financial history:** never overwrite or silently delete
    posted invoices, payments, deposit transactions or audit events.
7.  **Strict tenant isolation:** every organization's business data must
    be inaccessible to other organizations, including through guessed
    IDs or manipulated API requests.
8.  **Build incrementally:** deliver a tested MVP before optional
    marketplace, AI or native mobile functionality.

------------------------------------------------------------------------

# 2. Required technology stack

Use this stack unless the project owner explicitly approves a documented
change.

  ---------------------------------------------------------------------------
  Layer                   Required technology         Notes
  ----------------------- --------------------------- -----------------------
  Web application         Next.js, App Router,        Full-stack application
                          TypeScript                  

  UI                      React, Tailwind CSS,        Accessible, reusable
                          shadcn/ui                   components

  Database                Neon Serverless PostgreSQL  Primary system of
                                                      record

  ORM / migrations        Drizzle ORM + Drizzle Kit   Typed queries and
                                                      versioned migrations

  Backend                 Next.js server-side         Server Components,
                          application                 Server Actions and
                                                      Route Handlers

  Authentication          Better Auth with            Auth identity plus
                          organization/multi-tenant   organization membership
                          support                     

  Validation              Zod                         Validate all untrusted
                                                      input server-side

  Forms                   React Hook Form + Zod       Client-side UX; server
                                                      must revalidate

  File storage            S3-compatible object        Do not store uploaded
                          storage                     binary files in
                                                      PostgreSQL

  Background jobs         Durable scheduled/queue     Use a provider such as
                          service                     Inngest or Trigger.dev;
                                                      do not rely on
                                                      in-process timers

  Email                   Transactional email         Provider configurable
                          provider behind an adapter  

  SMS / WhatsApp          Indian SMS provider and     Template approval,
                          WhatsApp Business           consent and opt-out
                          Platform/provider           support

  Payments                Payment gateway adapter,    Gateway integration is
                          e.g. Razorpay or Cashfree   optional for MVP;
                                                      offline payment ledger
                                                      is required

  Testing                 Vitest, Playwright          Unit, integration and
                                                      end-to-end tests

  API documentation       OpenAPI for public/partner  Document Route Handler
                          APIs where needed           contracts

  Deployment              Vercel or equivalent        Separate development,
                          Next.js hosting + Neon      staging and production
                                                      environments

  Observability           Structured logs + error     Never log secrets, OTPs
                          monitoring                  or full identity
                                                      documents
  ---------------------------------------------------------------------------

## Architecture constraints

-   Next.js is the application backend; do not create a separate
    Java/Spring Boot service for this version.
-   Use PostgreSQL on Neon as the authoritative data store.
-   Use Drizzle for database access and migrations. Do not mix multiple
    ORMs.
-   All privileged database access must happen on the server.
-   Never connect to Neon directly from browser code.
-   Use Neon's serverless-compatible connection approach and pooled
    connection string for runtime workloads where appropriate. Use a
    direct connection string for migration workflows when required by
    Neon/Drizzle guidance.
-   Keep secrets in environment variables or the hosting platform's
    secret manager.
-   Avoid putting all business logic inside React components. Put domain
    logic in server-side service modules.
-   Use Route Handlers for webhooks and external API endpoints; use
    Server Actions for appropriate authenticated UI mutations. Both must
    call the same domain service layer.
-   Do not treat hiding a UI button as authorization. Enforce
    authorization in every server-side operation.

------------------------------------------------------------------------

# 3. Multi-tenancy, identity and authorization

## 3.1 Meaning of tenant in this application

There are two different concepts:

-   **SaaS organization/workspace:** the landlord, property-management
    business or agency that owns data in the application.
-   **Rental tenant:** the person who rents a property/unit from a
    landlord.

Do not confuse these concepts in code, database naming or authorization
logic. Prefer `organization` for the SaaS workspace and `renter` or
`occupant` for the person renting a unit. The product UI may call the
latter "Tenant".

## 3.2 Organization model

-   Every landlord or property-management business operates inside an
    organization/workspace.
-   A user can belong to more than one organization.
-   An organization can have multiple users and roles.
-   Every business record must belong to exactly one organization,
    directly or through a parent record with enforced ownership.
-   A user must explicitly select or be routed to an active organization
    when working in multiple organizations.
-   The active organization ID must be resolved from a verified
    server-side session and membership record. Never trust an
    organization ID supplied only by the browser.
-   Organization membership status must support invited, active,
    suspended and removed.
-   Support invitations by email or mobile number, with expiry and
    one-time acceptance.
-   An organization may contain multiple properties, units, staff,
    managers and rental tenants.

## 3.3 Authentication

Implement:

-   Sign-up and sign-in.
-   Email/password and/or passwordless email authentication as supported
    by the selected Better Auth configuration.
-   Mobile OTP can be added through a verified SMS provider adapter; do
    not implement insecure home-grown OTP storage.
-   Session expiry, rotation and revocation.
-   Sign-out from current session and all sessions.
-   Password reset / account recovery.
-   Email/mobile verification.
-   Rate limiting and abuse protection for authentication endpoints.
-   Optional MFA for platform administrators and organization owners.
-   Secure invitation acceptance.
-   Account deletion/deactivation workflow subject to legal retention
    obligations.

Use Better Auth's supported organization functionality or an equivalent
maintained integration. Pin compatible package versions and follow the
current official integration documentation during implementation. Do not
invent Better Auth APIs or plugin configuration.

## 3.4 Roles and permissions

Use organization-scoped roles and permission checks.

  -----------------------------------------------------------------------
  Role                                Scope and permissions
  ----------------------------------- -----------------------------------
  Platform super-admin                Platform operations, support and
                                      configuration; exceptional access
                                      to customer data must be audited

  Organization owner                  Full control of own organization,
                                      billing, members and business data

  Organization admin                  Manage organization properties,
                                      users and settings; cannot transfer
                                      ownership unless permitted

  Property manager                    Manage assigned properties/units,
                                      renter records, rent operations and
                                      maintenance

  Accountant                          View financial data,
                                      record/reconcile payments, expenses
                                      and reports; no identity-document
                                      access by default

  Rental tenant / renter              Access only their own tenancy,
                                      invoices, receipts, agreement
                                      documents and maintenance tickets

  Broker/agent                        Not required for MVP; later access
                                      only to explicitly assigned
                                      listings/leads

  Support agent                       Limited support tools; no
                                      unrestricted access to identity
                                      documents or payment secrets
  -----------------------------------------------------------------------

Implement permissions as server-side functions, e.g. `requireSession()`,
`requireOrganizationMembership()`, `requirePermission()` and
resource-scoped checks. Avoid scattered role-name comparisons.

## 3.5 Tenant-isolation requirements --- mandatory

-   Every organization-owned table must include `organization_id` unless
    ownership is unambiguously enforced through a parent relation and
    the query always joins through that parent.
-   Add indexes beginning with `organization_id` for common
    tenant-scoped access patterns.
-   All read/write queries must scope by the active organization.
-   Verify ownership of every referenced property, unit, tenancy,
    invoice, payment, document and ticket before use.
-   Prevent insecure direct object references (IDOR).
-   Consider PostgreSQL Row-Level Security (RLS) as a defence-in-depth
    control. If used with pooled/serverless connections, set and reset
    request-scoped database context safely inside a transaction; never
    rely on a connection session variable that can leak across pooled
    requests.
-   Application-level scoping is mandatory even if RLS is enabled.
-   Cross-organization access tests are release blockers.
-   Platform support access must use explicit, time-limited, audited
    elevation rather than a hidden universal bypass.
-   Do not expose internal database IDs where public opaque IDs are more
    appropriate.

## 3.6 Rental tenant portal access

A renter may not be an organization member in the same sense as a
landlord's staff. Provide a secure invitation/claim flow linking a
verified renter user account to a specific tenancy. The renter must only
see the tenancy records explicitly linked to them. A renter may have
multiple current or historical tenancies and must not gain access to
another renter's data.

------------------------------------------------------------------------

# 4. Product scope and delivery phases

## Phase 1 --- MVP (must be delivered)

1.  Authentication and organization/workspace creation.
2.  Organization member invitations and roles.
3.  Property and unit management.
4.  Rental tenant/renter directory.
5.  Tenancy creation, activation, renewal and move-out.
6.  Rent schedule and monthly invoice generation.
7.  Cash, bank transfer and external UPI payment recording.
8.  Partial payments and outstanding balance.
9.  Rent receipts.
10. Rent reminders (in-app and email; SMS/WhatsApp adapter-ready).
11. Basic expense tracking.
12. Landlord dashboard and renter portal.
13. Basic reports.
14. Audit log for important actions.
15. Responsive English UI, with localization architecture ready for
    Hindi.

## Phase 2 --- Operational management

-   Rental agreement templates and document storage.
-   Security deposit ledger and final settlement.
-   Maintenance tickets and work orders.
-   Utility bills and meter readings.
-   WhatsApp/SMS notifications.
-   Hindi UI and further regional localization.
-   Property manager and accountant workflows.
-   Advanced financial reports and exports.
-   Tenant move-in/move-out inspection and inventory.

## Phase 3 --- Growth

-   Public property listings and renter discovery.
-   Broker/agent workflows.
-   Online rent collection through a payment gateway.
-   Maintenance vendor directory and service referrals.
-   Subscription billing and plan limits.
-   Mobile apps/PWA enhancements.
-   AI-assisted document extraction or insights only with human review
    and privacy safeguards.

Do not build Phase 2/3 before the MVP core workflows and
tenant-isolation tests pass.

------------------------------------------------------------------------

# 5. Functional requirements

## 5.1 Onboarding and organization setup

-   User signs up and verifies the account.
-   User creates an organization/workspace.
-   Collect organization name, owner name, contact details, city, state,
    preferred language and timezone.
-   Default timezone: `Asia/Kolkata`; store timestamps in UTC and render
    in the organization/user timezone.
-   Default currency: INR (`INR`); store monetary amounts as integer
    paise or PostgreSQL `BIGINT` minor units, not floating-point
    numbers.
-   User can invite staff and assign roles.
-   User can switch organizations if they belong to multiple.
-   Provide onboarding checklist and sample/demo data option clearly
    separated from real data.

## 5.2 Property management

Property types: - Independent house - Apartment building - Individual
apartment - Shop - Office - Warehouse - Other configurable
commercial/residential type

Property fields: - Name/reference - Type - Address lines -
Locality/area - City - District - State - PIN code - Country (default
India) - Optional latitude/longitude - Description - Amenities -
Photos - Ownership/contact details where needed - Status: active,
archived

Functions: - Create, view, edit and archive properties. - Search/filter
by name, city, locality and type. - Attach multiple units to a
property. - Upload property images and documents. - Show occupancy
summary. - Do not hard-delete a property with financial or tenancy
history; archive it.

## 5.3 Unit management

A property can have multiple units. A standalone house can be
represented as a property with one unit.

Unit fields: - Property - Unit number/name - Floor - Configuration
(1BHK, 2BHK, room, shop, etc.) - Area and area unit - Furnished status -
Expected rent - Default security deposit - Availability status: vacant,
occupied, reserved, maintenance, inactive - Notes and images

Rules: - A unit cannot have overlapping active tenancies. - Occupancy
status should be derived from tenancy and maintenance state where
practical, not manually contradictory. - Unit history must show prior
tenancies and key events.

## 5.4 Renter / tenant management

Collect only data needed for rental operations.

Fields: - Full name - Mobile number - Email (optional) -
Current/permanent address (optional, purpose-specific) - Occupation
(optional) - Emergency contact (optional and consented) - Number of
occupants (optional) - Verification status and verification notes -
Documents only where lawful, necessary and consented - Communication
preference and consent status

Functions: - Add renter manually. - Invite renter to portal. - Link
renter account to tenancy. - Search and filter renters. - View current
and historical tenancies. - Deactivate/archive profile without
destroying transaction history. - Support a renter linked to more than
one tenancy over time.

Do not collect Aadhaar or other sensitive identity documents by default.
If a lawful business need requires identity verification, use a
compliant provider and collect the minimum necessary data with explicit
notice, consent, access controls and retention policy. Never store
Aadhaar authentication secrets or OTPs.

## 5.5 Tenancy lifecycle

Statuses: - Draft - Pending approval - Scheduled - Active - Notice
given - Expired - Moved out - Cancelled

Fields: - Organization - Property and unit - Renter(s) - Start date -
End date (optional for periodic tenancy) - Monthly rent - Due day -
Billing period rule - Security deposit agreed - Maintenance
arrangement - Rent escalation rules - Notice period - Grace period -
Late fee rule (optional) - Agreement reference/document - Notes

Functions: - Create draft tenancy. - Validate unit availability and date
overlap. - Activate tenancy after required steps. - Record rent terms
and changes as dated history. - Renew tenancy by creating a new term or
versioned agreement; preserve prior terms. - Record notice. - Move out
and close tenancy through a settlement workflow. - Keep historical
tenancy records immutable except controlled corrections with audit
trail.

## 5.6 Rent schedule and invoice generation

-   Generate a rent schedule based on tenancy terms.
-   Support monthly billing initially; design for weekly/quarterly
    billing later.
-   Support configurable due day and billing-period convention.
-   Support a tenancy starting mid-month with configurable prorated
    first rent. Show calculation clearly.
-   Support rent changes with effective dates.
-   Generate one invoice per tenancy per billing period, with a unique
    constraint to prevent duplicates.
-   Generate invoices using an idempotent scheduled job.
-   Invoice fields: invoice number, tenancy, billing period, issue date,
    due date, rent, charges, discounts/credits, total, amount paid,
    balance and status.
-   Statuses: draft, open/unpaid, partially paid, paid, overdue, void.
-   Never silently rewrite a posted invoice. Use credit/debit
    adjustments or a documented void-and-reissue workflow.
-   Do not automatically impose late fees unless the tenancy's
    configured rule and applicable law allow it.

## 5.7 Payment ledger

Payment methods: - Cash - Bank transfer / NEFT / IMPS - UPI paid outside
the app - Payment gateway - Cheque - Other

Payment fields: - Organization - Invoice and tenancy allocation - Amount
in minor units - Currency - Payment method - Received/paid date -
External reference/UTR/UPI reference (optional) - Recorded by - Notes -
Status - Reversal/refund reference where applicable

Rules: - Support partial and multiple payments. - Support one payment
allocated across multiple invoices only through an explicit allocation
model. - Prevent duplicate gateway webhook processing with idempotency
keys and unique provider event IDs. - A gateway payment is not
successful merely because the browser returns to a success URL. Verify
signed webhooks or provider API status. - Manual payment records must be
clearly labelled as manually recorded, with actor and timestamp. -
Corrections should use reversal/adjustment records, not destructive
edits. - Reconcile payment allocations and invoice balances
transactionally. - Generate receipts only for confirmed/recorded
payments and label payment method accurately. - Never store card
numbers, CVV, UPI PIN or banking credentials.

## 5.8 Rent reminders and notifications

Events: - Upcoming rent due - Rent due today - Overdue rent - Payment
receipt - Agreement expiry - Renewal due - Maintenance ticket update -
Move-out/inspection reminder

Requirements: - Organization-configurable reminder schedule. - Default
suggested schedule: 5 days before, 1 day before, on due date, and
configurable overdue follow-ups. - Channel preferences: in-app, email,
SMS, WhatsApp. - Store notification event, recipient, channel, template,
provider reference, delivery status and timestamps. - Respect consent,
opt-out and provider template requirements. - Retry transient failures
safely; avoid duplicate sends. - Allow landlord to send a manual
reminder. - Use a durable background-job provider; do not rely on
Next.js process memory or `setTimeout`. - Provide a notification history
and failure view.

## 5.9 Rent receipts

-   Create a printable/downloadable receipt after a payment is recorded.
-   Include organization/landlord details, renter, property/unit,
    amount, date, payment method, reference, billing period and receipt
    number.
-   Clearly show whether it is a receipt for full or partial rent.
-   Use a sequential or collision-safe receipt number scoped to
    organization and financial period.
-   PDF generation must be server-side or via a trusted rendering
    service.
-   Receipt regeneration must not change payment history.

## 5.10 Expense tracking

Expense categories: - Repairs and maintenance - Painting - Plumbing -
Electrical - Cleaning - Property tax - Insurance - Utilities paid by
owner - Society/maintenance charges - Brokerage - Other

Fields: - Property and optional unit - Category - Amount in minor
units - Expense date - Vendor/payee - Description - Receipt attachment -
Recorded by - Approval status if configured

Reports must distinguish rent revenue, owner expenses, deposits held and
net operating cash flow. A security deposit is a liability/amount held,
not rental income.

## 5.11 Renter portal

The renter portal must be simple and mobile-first.

Renter can: - View their current property/unit and tenancy summary. -
View rent amount and next due date. - View invoices and outstanding
balance. - View payment history. - Download receipts. - View shared
rental agreement documents. - Raise and track maintenance requests. -
View utility bills shared with them. - Update permitted contact
details. - View landlord/property manager contact details. - Receive
notifications.

Renter cannot: - View another renter's data. - View landlord's private
financial reports or other properties unless explicitly shared. - Edit
rent terms, invoices or payment ledger. - Access unshared
property/identity documents.

## 5.12 Dashboard and reports

Landlord/manager dashboard cards: - Total properties - Total units -
Occupied units - Vacant units - Occupancy rate - Expected rent for
selected period - Rent collected - Outstanding rent - Overdue invoices -
Expenses - Deposit balance held - Upcoming expiries

Reports: - Rent collection by month - Outstanding and overdue rent -
Property/unit occupancy - Property-wise income and expenses - Payment
method breakdown - Tenancy expiry/renewal - Expense summary - Deposit
liability/settlement report

All reports must be organization-scoped and support date filters. CSV
export is MVP; PDF export can follow. Show the report period and
generation time.

## 5.13 Platform administration

Platform admin features: - Organization/user overview - Account status
and abuse review - Subscription/plan configuration (when monetization is
enabled) - Support ticket management - Notification provider health -
Payment provider health - Feature flags - Audit access to support
actions - Basic platform metrics

Platform admin must not have silent unrestricted access to customer
documents. Any elevated support access must be authorized, time-limited,
reason-coded and audited.

------------------------------------------------------------------------

# 6. Future modules --- design for extension, do not build in MVP

## 6.1 Rental marketplace

-   Public property listing with owner consent.
-   Listing approval/moderation.
-   Search by city, locality, rent range, type and configuration.
-   Enquiry and visit scheduling.
-   Listing availability and expiry.
-   Contact privacy and spam protection.

## 6.2 Broker/agent

-   Agent profile and organization association.
-   Explicitly assigned listings.
-   Enquiry/lead pipeline.
-   Visit tracking.
-   Referral/commission ledger if legally and commercially appropriate.
-   No access to landlord financial or renter documents by default.

## 6.3 Maintenance vendor marketplace

-   Vendor profiles and service categories.
-   Service request assignment.
-   Quote and approval.
-   Work completion evidence.
-   Vendor payment/expense record.
-   Ratings and complaints moderation.

## 6.4 Subscription monetization

Potential plan configuration (not fixed until validated): - Free: 1
property / limited units - Basic: small landlord - Standard: growing
landlord - Professional: larger portfolio - Property manager: multiple
owners/workspaces

Plan limits must be configuration-driven, not hardcoded across UI
components. Support trial, active, past-due, cancelled and grace-period
states.

------------------------------------------------------------------------

# 7. Database design requirements

Use PostgreSQL with Drizzle schema definitions and checked-in
migrations. Use UUIDs or collision-safe opaque IDs for primary keys. Use
`timestamptz` for timestamps. Store money as integer minor units (paise)
and currency code. Avoid floating-point money.

## 7.1 Suggested core tables

### Identity and tenancy

-   `user` / Better Auth-managed identity tables
-   `session`
-   `account`
-   `verification`
-   `organization`
-   `organization_member`
-   `invitation`
-   `organization_settings`
-   `renter_profiles`
-   `renter_user_links`

Use the exact table names/schema required by the selected Better Auth
version and adapter. Do not manually duplicate or conflict with
auth-managed tables.

### Property and occupancy

-   `properties`
-   `property_units`
-   `property_documents`
-   `property_images`
-   `renters`
-   `tenancies`
-   `tenancy_renters`
-   `tenancy_terms_history`
-   `tenancy_events`
-   `rental_agreements`

### Billing and finance

-   `rent_schedules`
-   `rent_invoices`
-   `invoice_line_items`
-   `payments`
-   `payment_allocations`
-   `payment_reversals`
-   `rent_receipts`
-   `security_deposits`
-   `deposit_transactions`
-   `expenses`
-   `utility_bills`
-   `utility_meter_readings`

### Operations

-   `maintenance_tickets`
-   `maintenance_comments`
-   `maintenance_attachments`
-   `vendors` (future)
-   `notifications`
-   `notification_templates`
-   `notification_preferences`
-   `scheduled_jobs` only if required by the chosen job system
-   `audit_logs`
-   `support_tickets`
-   `subscriptions` (later)

## 7.2 Database rules

-   Add `organization_id` to organization-owned records.
-   Use foreign keys and appropriate delete restrictions.
-   Prefer `ON DELETE RESTRICT` for financial and historical records.
-   Use soft archive/status fields for business entities where
    appropriate; do not use soft delete as a substitute for
    authorization.
-   Add unique constraints for organization-scoped property/unit
    references, invoice period per tenancy, receipt numbers and provider
    webhook event IDs.
-   Add checks for non-negative money values where applicable.
-   Add indexes for `organization_id`, status, due date, property, unit,
    tenancy, renter and created timestamp based on query patterns.
-   Add created/updated timestamps and actor IDs to important business
    tables.
-   Use database transactions for invoice posting, payment allocation,
    deposit settlement and tenancy move-out.
-   Prevent overlapping tenancy dates for a unit using a robust
    database/application strategy. Consider PostgreSQL range/exclusion
    constraints if compatible with the chosen tenancy status model;
    otherwise enforce inside a serializable/locked transaction and test
    concurrency.
-   Keep a data dictionary and ERD in `/docs`.

## 7.3 Suggested relationship overview

``` text
Organization
 ├── Organization Members ├── Users
 ├── Properties
 │    └── Property Units
 │         └── Tenancies
 │              ├── Tenancy Renters ── Renters
 │              ├── Tenancy Terms History
 │              ├── Rental Agreements
 │              ├── Rent Schedules
 │              ├── Rent Invoices
 │              │    └── Payment Allocations ── Payments
 │              ├── Security Deposits
 │              └── Tenancy Events
 ├── Expenses
 ├── Utility Bills
 ├── Maintenance Tickets
 ├── Notifications
 └── Audit Logs
```

The ERD is a conceptual guide. Final schema must include constraints,
indexes and ownership paths.

------------------------------------------------------------------------

# 8. Backend application structure

Use a feature-oriented modular structure. Suggested layout:

``` text
src/
  app/
    (public)/
    (auth)/
    (dashboard)/
      dashboard/
      properties/
      units/
      renters/
      tenancies/
      rent/
      payments/
      expenses/
      maintenance/
      reports/
      settings/
    renter-portal/
    api/
      auth/
      webhooks/
      v1/
  components/
    ui/
    layout/
    forms/
    tables/
    feedback/
  features/
    auth/
    organizations/
    properties/
    units/
    renters/
    tenancies/
    rent/
    payments/
    deposits/
    expenses/
    maintenance/
    notifications/
    reports/
  server/
    auth/
    db/
    permissions/
    storage/
    jobs/
    integrations/
    audit/
  lib/
    validation/
    formatting/
    dates/
    money/
  db/
    schema/
    migrations/
    seed/
  tests/
docs/
```

Each feature should separate: - UI components and hooks. - Zod
schemas. - Server actions/Route Handlers. - Domain/service functions. -
Database queries/repositories. - Permission checks. - Tests.

Do not put database queries in client components. Do not expose
server-only modules to client bundles. Mark secret-bearing modules with
Next.js server-only protections where appropriate.

------------------------------------------------------------------------

# 9. API and server-action requirements

Use `/api/v1` for versioned external or webhook-facing APIs. UI
mutations may use Server Actions, but must invoke the same server-side
services as the API.

Suggested endpoints:

  ---------------------------------------------------------------------------------------
  Domain                  Endpoint                                Method
  ----------------------- --------------------------------------- -----------------------
  Auth                    `/api/auth/*`                           Provider-defined

  Organizations           `/api/v1/organizations`                 GET/POST

  Organization members    `/api/v1/organizations/:id/members`     GET/POST

  Properties              `/api/v1/properties`                    GET/POST

  Property detail         `/api/v1/properties/:id`                GET/PATCH

  Units                   `/api/v1/properties/:id/units`          GET/POST

  Renters                 `/api/v1/renters`                       GET/POST

  Tenancies               `/api/v1/tenancies`                     GET/POST

  Tenancy move-out        `/api/v1/tenancies/:id/move-out`        POST

  Rent invoices           `/api/v1/rent/invoices`                 GET

  Generate invoices       `/api/v1/rent/invoices/generate`        POST/internal job

  Payments                `/api/v1/payments`                      GET/POST

  Payment webhook         `/api/v1/webhooks/payments/:provider`   POST

  Expenses                `/api/v1/expenses`                      GET/POST

  Maintenance             `/api/v1/maintenance/tickets`           GET/POST

  Reports                 `/api/v1/reports/:reportType`           GET
  ---------------------------------------------------------------------------------------

For every mutation: - Authenticate. - Resolve active organization from
trusted session/membership. - Check permission. - Validate request with
Zod. - Verify ownership of all referenced records. - Execute service
transaction. - Write audit event where required. - Return a consistent
response shape. - Avoid leaking whether another organization owns a
guessed ID.

Use pagination, filtering, sorting and bounded query sizes. Add rate
limits to public/authentication/webhook-sensitive routes.

------------------------------------------------------------------------

# 10. UI/UX requirements

## 10.1 Visual direction

-   Clean, modern SaaS interface.
-   Calm, professional visual style.
-   Mobile-first responsive layouts.
-   Accessible contrast and keyboard navigation.
-   Use a consistent spacing, typography, colour and component system.
-   Avoid overcrowded dashboards.
-   Use plain language rather than technical accounting terms where
    possible.
-   Support English initially; prepare translation dictionaries for
    Hindi and regional languages.
-   Use INR formatting such as `₹10,000`.
-   Use Indian date display, e.g. `08 Dec 2026`, while storing canonical
    timestamps/dates.
-   Provide loading, empty, error, success and permission-denied states.
-   Confirm destructive or financial actions.
-   Provide clear status labels for vacant, occupied, due, overdue,
    partial and paid.

## 10.2 Main navigation

Landlord/manager: - Dashboard - Properties - Units - Renters -
Tenancies - Rent & invoices - Payments - Expenses - Maintenance -
Reports - Team / members - Settings

Renter: - Home - My tenancy - Rent & invoices - Payment history -
Receipts - Agreement - Maintenance - Profile

Platform admin: - Overview - Organizations - Users - Support - Plans
(later) - Integrations - Audit and system health

## 10.3 Required screens

Build and test at least: 1. Sign up / sign in / verification. 2. Create
organization. 3. Organization switcher. 4. Onboarding checklist. 5.
Dashboard. 6. Property list / add / edit / detail. 7. Unit list / add /
edit / detail. 8. Renter list / add / profile. 9. Tenancy list / create
/ detail / renewal / move-out. 10. Rent invoice list / invoice detail.
11. Record payment / payment detail. 12. Receipt view / print. 13.
Expense list / add / detail. 14. Renter portal home. 15. Renter invoice
and receipt views. 16. Settings / team members / invitations. 17.
Notification history. 18. Basic reports. 19. Platform admin overview.

Every screen must have explicit loading, empty, error and unauthorized
states.

------------------------------------------------------------------------

# 11. Important business workflows

## 11.1 Add property and unit

1.  User creates property.
2.  Server validates fields and organization membership.
3.  Property is saved under active organization.
4.  User adds one or more units.
5.  Unit is initially vacant unless another valid state applies.
6.  Audit events are recorded.

## 11.2 Onboard renter and start tenancy

1.  Create or select renter profile.
2.  Select property and unit.
3.  Enter tenancy dates and commercial terms.
4.  Validate unit availability and date overlap.
5.  Preview first rent/proration, deposit and due date.
6.  Save as draft or pending.
7.  Complete agreement/deposit steps as configured.
8.  Activate tenancy.
9.  Create rent schedule.
10. Invite renter to portal.
11. Queue notifications.

## 11.3 Monthly rent cycle

1.  Durable scheduled job finds eligible active tenancies.
2.  Generate invoice idempotently for each billing period.
3.  Skip duplicate invoices using database uniqueness.
4.  Calculate due/overdue state.
5.  Queue reminders according to organization settings.
6.  Dashboard and reports reflect invoice balances.

## 11.4 Record offline payment

1.  Authorized user opens invoice.
2.  Enters amount, date, method and reference.
3.  Server validates amount and invoice ownership.
4.  Transaction creates payment and allocation.
5.  Invoice paid/partial balance is recalculated.
6.  Receipt number is generated.
7.  Audit event is recorded.
8.  Renter is notified if configured.

## 11.5 Move-out and deposit settlement

1.  Record notice and intended move-out date.
2.  Prepare final rent and utility statement.
3.  Complete inspection and inventory.
4.  Record agreed deductions with evidence/notes.
5.  Calculate deposit refund.
6.  Record refund/payment and acknowledgement.
7.  Close tenancy.
8.  Mark unit vacant only when handover is complete.
9.  Preserve all prior records.

------------------------------------------------------------------------

# 12. Security, privacy and compliance

Implement security from the first migration, not as a final polish task.

-   Enforce authentication and authorization on every protected server
    action and Route Handler.
-   Use secure, HTTP-only, SameSite cookies through the authentication
    framework.
-   Protect against CSRF according to the chosen framework/auth pattern.
-   Validate and normalize all user input.
-   Rate-limit login, OTP, invitations, public forms and sensitive
    operations.
-   Use parameterized queries through Drizzle.
-   Restrict upload file types, sizes and content; scan files where
    feasible.
-   Use private object storage and short-lived signed URLs.
-   Do not place private documents in public buckets.
-   Do not log access tokens, OTPs, secrets, full identity documents or
    sensitive payment data.
-   Use least-privilege database and storage credentials.
-   Separate dev/staging/prod databases and secrets.
-   Enable backups and test restoration.
-   Maintain audit logs for permission changes, financial events,
    document access and support elevation.
-   Define data retention, export, correction and deletion procedures.
-   Provide clear privacy notice and consent capture.
-   Collect only data needed for the stated rental purpose.
-   Review applicable Indian privacy/data-protection law, consumer
    rules, payment-provider requirements and state-specific
    rental/stamp-duty/registration requirements with qualified
    professionals.
-   Do not represent the application as providing legal advice or
    guaranteeing tenant verification.

------------------------------------------------------------------------

# 13. Testing and acceptance criteria

## 13.1 Mandatory test categories

-   Unit tests for money, date, proration, rent schedule and invoice
    calculations.
-   Integration tests for database constraints and transactions.
-   Authentication and permission tests.
-   Cross-organization isolation tests.
-   API/Server Action validation tests.
-   Payment allocation and webhook idempotency tests.
-   Scheduled invoice generation idempotency tests.
-   Playwright end-to-end tests for landlord and renter journeys.
-   Responsive UI tests for mobile and desktop.
-   Accessibility checks for key screens.
-   Backup/restore and deployment smoke tests.

## 13.2 Release-blocking acceptance criteria

1.  Organization A cannot read, update, delete or infer Organization B's
    properties, renters, tenancies, invoices, payments, documents or
    reports.
2.  A renter can access only their linked tenancy data.
3.  A property manager can access only assigned/authorized properties if
    assignment-level restrictions are enabled.
4.  A unit cannot have overlapping active tenancies.
5.  Duplicate invoice generation does not create duplicate invoices.
6.  Partial and multiple payments calculate the correct outstanding
    amount.
7.  Payment webhook retries do not create duplicate payments.
8.  Financial records cannot be silently deleted or overwritten.
9.  Receipt totals match the associated confirmed payment allocation.
10. A move-out preserves historical records and correctly settles the
    deposit.
11. All important actions are attributable to an actor and timestamp.
12. No secrets or private documents are exposed to the browser or public
    URLs.
13. Core workflows work on a mobile viewport.
14. Errors are actionable and do not expose stack traces or database
    details to end users.

------------------------------------------------------------------------

# 14. Seed data and demo environment

Create development-only seed data: - One demo organization. - One owner
and one manager. - Three properties with multiple units. - At least five
renter profiles. - Active, vacant and historical tenancies. - Paid,
partially paid and overdue invoices. - Cash, bank and external UPI
payment examples. - Expenses and maintenance tickets.

Never seed demo users or predictable passwords into production. Clearly
mark demo data.

------------------------------------------------------------------------

# 15. Environment configuration

Create `.env.example` with variable names and descriptions only. Never
commit real secrets.

Expected configuration categories: - `DATABASE_URL` --- Neon pooled
runtime connection. - `DATABASE_URL_DIRECT` --- direct connection for
migrations if required. - Better Auth secret and base URL. - Application
base URL. - Object storage endpoint, bucket, region, access key and
secret. - Email provider API key and sender. - SMS provider
credentials. - WhatsApp provider credentials and webhook verification
secret. - Payment gateway keys and webhook secret. - Background job
signing key. - Error monitoring DSN.

Validate required environment variables at startup/build as appropriate.
Fail safely with a clear server-side message if a required production
setting is missing.

------------------------------------------------------------------------

# 16. Deployment and operations

-   Create separate Neon branches/databases for development, staging and
    production.
-   Use migration scripts in CI/CD; do not auto-push schema changes to
    production.
-   Run type checks, lint, unit tests and build in CI.
-   Run database migrations as a controlled deployment step.
-   Configure secure environment variables per environment.
-   Configure custom domain, HTTPS and security headers.
-   Configure scheduled jobs and webhook endpoints.
-   Add health/readiness checks.
-   Monitor error rates, slow queries, job failures and notification
    delivery.
-   Document rollback and database recovery procedures.
-   Use feature flags for incomplete modules.

------------------------------------------------------------------------

# 17. Required project documentation

The coding agent must create and maintain:

-   `README.md` --- setup, scripts and local development.
-   `AGENTS.md` --- instructions and constraints for AI coding agents.
-   `docs/PRODUCT_REQUIREMENTS.md` --- product scope and workflows.
-   `docs/ARCHITECTURE.md` --- system architecture and decisions.
-   `docs/DATABASE.md` --- ERD, tables, constraints and indexes.
-   `docs/AUTH_AND_MULTI_TENANCY.md` --- authentication, organizations,
    roles and isolation.
-   `docs/API.md` --- endpoints, schemas and examples.
-   `docs/SECURITY.md` --- threat model and controls.
-   `docs/TESTING.md` --- test strategy and commands.
-   `docs/DEPLOYMENT.md` --- environments, migrations and deployment.
-   `docs/DECISIONS.md` --- architecture decision records and
    deviations.

------------------------------------------------------------------------

# 18. Instructions to the AI development agent

You are the lead product engineer. Implement the system according to
this manifest.

## Before coding

1.  Inspect the existing repository and identify whether it is new or an
    existing application.
2.  Read this entire manifest.
3.  Check current official documentation for Next.js, Neon, Drizzle and
    Better Auth before choosing package versions or configuration. Do
    not invent APIs.
4.  Propose the final folder structure, auth configuration,
    tenant-isolation strategy and database ERD.
5.  Identify unresolved decisions and state sensible defaults. Ask only
    questions that block implementation.
6.  Create a phased implementation plan with testable milestones.

## During implementation

1.  Use TypeScript strict mode.
2.  Follow the required stack.
3.  Use Drizzle schema and migrations.
4.  Keep all database access server-side.
5.  Use Zod validation at trust boundaries.
6.  Centralize organization resolution and permission checks.
7.  Enforce tenant isolation in every query and mutation.
8.  Use transactions for financial and tenancy state transitions.
9.  Use integer minor units for money.
10. Use durable background jobs for scheduled work.
11. Write tests alongside each feature.
12. Keep UI components reusable and accessible.
13. Keep secrets and private files server-side.
14. Do not add unrelated dependencies or speculative features.
15. Do not silently change product or architecture requirements.

## Work sequence

Milestone 1: Repository setup, design system, database connection, auth
and organization model.

Milestone 2: Organization membership, roles, property and unit
management.

Milestone 3: Renter profiles and tenancy lifecycle.

Milestone 4: Rent schedules, invoices, payments, receipts and audit
ledger.

Milestone 5: Dashboards, renter portal, notifications and expenses.

Milestone 6: Reports, security hardening, cross-tenant tests and
deployment.

For each milestone: - List files created/changed. - Explain schema
changes and migrations. - Run lint, typecheck, tests and build. - Report
test results honestly. - Document known limitations. - Do not claim
completion if tests have not passed.

## Definition of done

The MVP is complete only when all Phase 1 functionality is implemented,
documented, tested, deployable and passes the release-blocking
acceptance criteria in Section 13.

If a requirement cannot be implemented as written, explain why, propose
the safest alternative and wait for approval before making a material
architectural change.
