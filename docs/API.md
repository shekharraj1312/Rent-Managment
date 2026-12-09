# API

## Authentication: `/api/auth/*` (Better Auth)

These endpoints are mounted by `src/app/api/auth/[...all]/route.ts`. The app uses:

| Endpoint | Used for |
|---|---|
| `POST /api/auth/phone-number/send-otp` `{ phoneNumber }` | Send a WhatsApp OTP. `429` returns a message telling the user how long to wait. |
| `POST /api/auth/phone-number/verify` `{ phoneNumber, code }` | Verify the code and sign in, creating the user if new |
| `POST /api/auth/sign-up/email`, `/sign-in/email` | Email and password |
| `POST /api/auth/request-password-reset`, `/reset-password` | Password recovery |
| `GET /api/auth/get-session`, `POST /sign-out`, `/revoke-sessions` | Sessions |
| `POST /api/auth/organization/set-active` | Switch the active organization (our Server Action checks the membership status first) |

These are **disabled**, because our own services handle them: `/organization/create`, `update`, `delete`, `invite-member`, `accept-invitation`, `reject-invitation`, `cancel-invitation`, `add-member`, `remove-member`, `update-member-role`, `leave`, and the role-CRUD endpoints.

Every **admin plugin** endpoint (`/api/auth/admin/*`, including impersonation) is also disabled: the plugin only supplies `user.role` and the sign-in check for suspended logins (ADR-045).

## Server Actions (UI mutations)

Every action returns `ActionResult<T>`:

```ts
{ ok: true, data: T }
| { ok: false, code: "VALIDATION_ERROR" | "UNAUTHENTICATED" | "ACCESS_DENIED" | "NO_ACTIVE_ORGANIZATION" | "DOMAIN_ERROR" | "INTERNAL_ERROR",
    error: string, fieldErrors?: Record<string, string[]> }
```

| Action | Input | Notes |
|---|---|---|
| `createOrganizationAction` | `{ organizationName, ownerName, city, state, contactPhone?, contactEmail? }` | Sets the new organization as active |
| `switchOrganizationAction` | `{ organizationId }` | Requires an active membership. Audited. |
| `updateOrganizationSettingsAction` | same as create | `settings:update` + `organization:update` |
| `createPropertyAction` | property fields + `createSingleUnit?` | `property:create`. Duplicate name → `DOMAIN_ERROR` |
| `updatePropertyAction` | `{ propertyId, ...fields }` | `property:update`; refused while archived |
| `archivePropertyAction` / `restorePropertyAction` | `{ propertyId }` | `property:archive`; archive refused while a unit is occupied |
| `setPropertyAssignmentsAction` | `{ propertyId, memberIds[] }` | `member:update`; only active property managers |
| `createUnitAction` | `{ propertyId, unit: {...} }` | `unit:create`; rupees as text → paise |
| `updateUnitAction` | `{ unitId, unit: {...} }` | `unit:update` |
| `setUnitStatusAction` | `{ unitId, status }` | vacant/reserved/maintenance/inactive; never occupied (ADR-018) |
| `createInvitationAction` | `{ contact, role }` | `invitation:create`. Returns `{ url, emailed, channel, organizationName }`; the URL is shown once |
| `regenerateInvitationLinkAction` / `revokeInvitationAction` | `{ invitationId }` | Old link stops working |
| `acceptInvitationAction` | `{ token }` | Signed-in user's verified phone or email must match; sets the organization active |
| `changeMemberRoleAction` | `{ memberId, role }` | `member:update`; owner rules (below) |
| `setMemberStatusAction` | `{ memberId, status: active\|suspended }` | `member:update` |
| `removeMemberAction` | `{ memberId }` | `member:delete`; history kept, assignments removed |
| `createRenterAction` / `updateRenterAction` | renter fields / `{ renterId, renter }` | `renter:create` / `renter:update`. Duplicate active mobile → `DOMAIN_ERROR` |
| `archiveRenterAction` / `restoreRenterAction` | `{ renterId }` | `renter:archive`; refused while on a live tenancy |
| `createTenancyAction` | unit, renter (new or existing), dates, rent, deposit, billing terms, `activate?` | `tenancy:create` (+ `tenancy:activate` when activating). Overlap → `DOMAIN_ERROR` (`TENANCY_OVERLAP`) |
| `activateTenancyAction` | `{ tenancyId }` | `tenancy:activate`. Future start → scheduled, unit reserved; otherwise active, unit occupied |
| `updateDraftAction` | `{ tenancyId, ...terms }` | `tenancy:update`; drafts only |
| `updateTenancyDetailsAction` | `{ tenancyId, dueDay, graceDays, noticePeriodDays, escalation…, notes }` | `tenancy:update`; dates and rent change only through the actions below |
| `giveNoticeAction` / `withdrawNoticeAction` | `{ tenancyId, noticeGivenOn, moveOutDate, givenBy }` / `{ tenancyId }` | `tenancy:move_out` |
| `renewTenancyAction` | `{ tenancyId, newEndDate, newRent?, newMaintenanceCharge?, effectiveFrom?, note? }` | `tenancy:update`; adds a renewal terms row |
| `reviseRentAction` | `{ tenancyId, effectiveFrom, rent, maintenanceCharge?, note? }` | `tenancy:update`; adds a revision terms row |
| `cancelTenancyAction` | `{ tenancyId, reason }` | `tenancy:activate`; frees the unit (ADR-024) |
| `addCoRenterAction` / `removeCoRenterAction` | `{ tenancyId, renter }` / `{ tenancyId, renterId }` | `tenancy:update`; the primary renter can't be removed |
| `updateBillingSettingsAction` | `{ landlordPan?, invoiceLeadDays }` | `settings:update` |
| `generateDueInvoicesAction` | `{ tenancyId }` | `invoice:create`; idempotent, returns `{ created }` |
| `createChargeInvoiceAction` | `{ tenancyId, description, amount, dueDate }` | `invoice:create`; ad-hoc invoice, credit applied |
| `adjustInvoiceAction` | `{ invoiceId, direction: charge\|credit, amount, description }` | `invoice:create`; adds a signed line, refused on void or below what's paid |
| `voidInvoiceAction` | `{ invoiceId, reason }` | `invoice:void`; refused once anything is paid |
| `recordPaymentAction` | `{ tenancyId, invoiceId?, amount, method, paidOn, reference?, notes?, idempotencyKey }` | `payment:record`. Returns `{ paymentId, receiptId, replayed }`; same key → same payment (ADR-035) |
| `reversePaymentAction` | `{ paymentId, reason }` | `payment:reverse` |
| `recordDepositAction` | `{ tenancyId, kind: received\|refund\|adjustment_up\|adjustment_down, amount, occurredOn, method?, reference?, note? }` | `deposit:record`; held balance can't go negative |
| `moveOutPreviewAction` | `{ tenancyId, moveOutDate }` | `tenancy:move_out`; computes the final statement without saving |
| `updateReminderSettingsAction` | `{ remindersEnabled, reminderDaysBefore[], overdueReminderEveryDays, overdueReminderMax }` | `settings:update` (ADR-039) |
| `invitePortalAction` | `{ renterId }` | `renter:update`. Returns `{ url, message, phoneNumber }`; the URL is shown once (ADR-038) |
| `revokePortalAction` | `{ renterId }` | `renter:update`; ends the renter's portal access at once |
| `claimPortalAction` | `{ token }` | Signed-in user whose verified mobile matches the renter. Codes `INVITE_*`, `ALREADY_LINKED` |
| `updateMyContactAction` | `{ email?, communicationPreference }` | Renter portal; applies to every linked renter record |
| `markMyNotificationsReadAction` / `markNotificationsReadAction` | `{ ids? }` | Renter / staff inbox; all unread when `ids` is omitted |
| `createTicketAction` | `{ unitId, title, description?, category, priority }` | `maintenance:create`; linked to the unit's current tenancy |
| `updateTicketAction` | `{ ticketId, status?, priority?, note? }` | `maintenance:update`; status moves follow ADR-042; renters are notified |
| `addStaffCommentAction` | `{ ticketId, body, internal }` | `maintenance:update`; internal notes are never shown to renters |
| `raiseTicketAction` / `commentOnMyTicketAction` | `{ tenancyId, title, description?, category }` / `{ ticketId, body }` | Renter portal; current homes only, not on closed requests; staff are notified |
| `createExpenseAction` | `{ propertyId, unitId?, category, amount, expenseDate, payee?, description?, method?, reference?, maintenanceTicketId? }` | `expense:create`; no future dates |
| `voidExpenseAction` | `{ expenseId, reason }` | `expense:update` (owners, admins, accountants) |
| `sendReminderAction` | `{ invoiceId }` | `notification:send`; once per invoice per day; returns `{ inApp, emailsSent, emailsFailed }` |
| `retryFailedEmailsAction` | `{}` | `notification:send` |
| `moveOutAction` | `{ tenancyId, moveOutDate, deductions[], applyDepositToDues, refundMethod, refundReference?, notes?, handoverComplete: true }` | `tenancy:move_out` (ADR-032) |

Team rules: nobody changes their own membership; only owners change owners or grant owner; an organization always keeps at least one active owner.

Renter portal actions resolve the caller's renter links from the session (never from input) and filter every query by them; a record outside them gives the same not-found as a missing one.

Property managers see and act on **assigned properties only** (tenancies included; renters they created or who rent in those properties). Every property and unit query adds an `EXISTS` check on `property_assignments` for them, and an unassigned or foreign ID gives the same not-found or access-denied result as a missing one.

M6 actions:

| Action | Input | Who |
|---|---|---|
| `suspendOrganizationAction`, `reactivateOrganizationAction` | `{ organizationId, reason }` | platform admin (`requirePlatformAdmin`) |
| `suspendUserAction`, `reactivateUserAction` | `{ userId, reason }` | platform admin; never self or another admin |

App-level rate limits (ADR-046):

| Action | Limit |
|---|---|
| `claimPortalAction` | 10 per hour per user |
| `raiseTicketAction` | 10 per hour per user |
| `commentOnMyTicketAction` | 30 per hour per user |
| `invitePortalAction`, `createInvitationAction`, `regenerateInvitationLinkAction` | 50 per hour per organization |
| `sendReminderAction` | 100 per hour per organization |

Over the limit, the action returns `RATE_LIMITED` with a message saying when to try again.

## Route handlers

| Route | Notes |
|---|---|
| `GET /api/receipts/{receiptId}/pdf` | Receipt PDF for a signed-in member with `payment:read` in scope; anything else is 404. `Cache-Control: private, no-store` |
| `GET /api/portal/receipts/{receiptId}/pdf` | Receipt PDF for the renter whose tenancy it belongs to; anything else is 404 |
| `GET /api/reports/{type}/csv?from&to&propertyId` | Report CSV for a member with `report:export` (owner, admin, accountant); anything else is 404. 30 exports per 10 minutes per user (429 with `Retry-After`). Each export is audited. `private, no-store` (ADR-044) |
| `/api/inngest` | Inngest endpoint for the `daily-billing` function (invoices, then rent reminders); requests are signed with `INNGEST_SIGNING_KEY` |

## `/api/v1`

Not built yet. Versioned REST endpoints arrive with the features that need external access (manifest §9), and they will call the same services as the Server Actions.
