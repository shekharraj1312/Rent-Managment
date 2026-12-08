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

Team rules: nobody changes their own membership; only owners change owners or grant owner; an organization always keeps at least one active owner.

Property managers see and act on **assigned properties only**. Every property and unit query adds an `EXISTS` check on `property_assignments` for them, and an unassigned or foreign ID gives the same not-found or access-denied result as a missing one.

## `/api/v1`

Not built yet. Versioned REST endpoints arrive with the features that need external access (manifest §9), and they will call the same services as the Server Actions.
