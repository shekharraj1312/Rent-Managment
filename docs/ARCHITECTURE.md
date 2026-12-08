# Architecture

## Overview

One Next.js 16 application (App Router, TypeScript strict) acts as both the UI and the backend. PostgreSQL is the system of record: local Postgres during development, Neon in staging and production. There is no separate backend service (manifest §2).

```
Browser ──► proxy.ts (optimistic redirect only)
        ──► Server Components (pages)       ─┐
        ──► Server Actions (UI mutations)    ├─► features/*/service.ts ─► Drizzle ─► Postgres
        ──► Route Handlers (/api/auth, later /api/v1, webhooks) ─┘
                  │
                  └─► server/permissions (requireOrgContext, requirePermission)
                  └─► server/audit (writeAudit, same transaction)
                  └─► server/integrations (OTP: console | WhatsApp; email: console | Resend)
```

## Layers

| Layer | Location | Rules |
|---|---|---|
| Routes and pages | `src/app` | Thin. Session reads sit behind `<Suspense>` (Cache Components). |
| Feature modules | `src/features/<name>` | `validation.ts` (Zod), `service.ts` (domain and transactions), `actions.ts` (`"use server"`), UI components |
| Server platform | `src/server` | `auth`, `db`, `permissions`, `audit`, `integrations`, `env`, `logger`. All of it is marked `server-only`. |
| Shared pure code | `src/lib` | Safe for both client and server: phone, IDs, utils, India constants |
| Database | `src/db/schema`, `src/db/migrations` | Drizzle schema with checked-in SQL migrations |

Server Actions and future `/api/v1` Route Handlers call the **same** service functions (manifest §2).

## Key technical choices

See [DECISIONS.md](DECISIONS.md) for the reasoning behind each:
- `node-postgres` driver in every environment, using Neon's pooled URL at runtime (ADR-004)
- Better Auth with the phone-number and organization plugins (ADR-005)
- Organization creation in our own transactional service (ADR-006)
- `APP_ENV`, separate from `NODE_ENV`, for deployment-environment guards (ADR-008)
- Cache Components left enabled, with authenticated UI streamed behind Suspense (ADR-009)

## Request lifecycle for a mutation

1. A client form submits to a Server Action.
2. `runAction(schema, raw, handler)` validates the input with Zod. Failures return `{ ok: false, fieldErrors }`.
3. `requireSession()` or `requireOrgContext(permission)` resolves the user and the active organization from the **server-side session row**, then checks for an active membership and the permission.
4. The service runs inside `db.transaction`, including `writeAudit(tx, …)`.
5. Known errors map to safe messages. Unknown errors are logged, and the user sees a generic message (no stack traces).
