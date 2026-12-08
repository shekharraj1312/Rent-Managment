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

## `/api/v1`

Not built yet. Versioned REST endpoints arrive with the features that need external access (manifest §9), and they will call the same services as the Server Actions.
