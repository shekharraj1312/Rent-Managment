# Security

## Threat model (current scope)

| Threat | Control | Status |
|---|---|---|
| Cross-organization data access (IDOR, forged org ID) | Organization context comes only from the server-side session and the membership row. One generic denial error. Isolation test suite. | ✅ M1 (organization context); extended every milestone |
| Suspended or removed staff keep access | `member.status` is checked on every request | ✅ |
| OTP brute force | 3 attempts per code, 5-minute expiry, per-IP verify limit | ✅ |
| OTP flooding (cost, harassment) | Per-number throttle (30 s cooldown, 5 per hour) plus a per-IP ceiling | ✅ |
| Password brute force | 5 sign-in attempts per minute per IP. Passwords are hashed by Better Auth. | ✅ |
| CSRF | Better Auth origin check; SameSite cookies; Server Actions are POST-only | ✅ |
| Session theft or reuse | HTTP-only cookies, secure over https, server-side revocation (tested: a replayed cookie fails after sign-out), sign-out everywhere, sessions revoked on password reset | ✅ |
| Tampering with history | `audit_logs` append-only trigger (tested) | ✅ |
| Leaking internals | `runAction` maps errors to safe messages; error boundaries show no details | ✅ |
| Secrets in the browser bundle | `server-only` on every server module; only `NEXT_PUBLIC_APP_URL` is public | ✅ |
| Misconfigured production | Startup env validation; console OTP and email refused when `APP_ENV` is staging or production | ✅ |
| Secrets or PII in logs | Structured logger; masked phone numbers; OTPs never logged outside the development console sender | ✅ |
| Account enumeration through password reset | Identical response whether or not the account exists | ✅ |
| Database row-level security | Forced RLS on every RentEase org table; staff writes run in `orgTx` (transaction-local organization). Tests check every table and that the app role cannot bypass RLS. Reads outside a transaction still rely on the application filters (ADR-043). | ✅ M6 |
| Abuse of app actions (spam tickets, link guessing, export scraping) | Fixed-window limits per user or organization on portal claims, renter tickets and replies, invitation links, manual reminders and CSV exports (`src/server/rate-limit.ts`, ADR-046) | ✅ M6 |
| Platform staff overreach | Platform admins see counts and masked identifiers only; suspend/reactivate needs a reason and is audited; role granted only from the CLI; Better Auth admin endpoints and impersonation disabled (ADR-045) | ✅ M6 |
| Spreadsheet formula injection in exports | CSV cells starting with `= + - @`, tab or CR are prefixed with `'` | ✅ M6 |
| Untracked data exports | Every CSV export is audited (who, which report, period) | ✅ M6 |
| File upload abuse | Private R2 bucket, signed URLs, type and size limits | When uploads arrive |
| Clickjacking, MIME sniffing, mixed content, referrer leaks | CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), X-Frame-Options DENY, nosniff, strict Referrer-Policy, Permissions-Policy, HSTS, COOP; `X-Powered-By` removed (`next.config.ts`) | ✅ M6 |
| Secrets in the browser bundle (verified) | `pnpm check:bundle` scans the built client bundle for every secret value and server-only variable name | ✅ M6 |
| MFA for owners and platform admins | Not built. Sign-in is a one-time code to the user's own phone (possession). TOTP for platform admins is the next step before anyone but the founder holds the role. | Deferred |

## Known limitations

- The CSP allows inline scripts (`'unsafe-inline'`): Next.js injects inline bootstrap scripts and pages are statically prerendered, so per-request nonces are not available. All other sources are same-origin.
- Time-limited, reason-coded support access to customer records (manifest §5.13) is not built; platform admins have no access to customer records at all.
- OTP codes are stored in plaintext for up to 5 minutes (Better Auth design).
- The WhatsApp sender is untested until the Meta Business account exists.
- Privacy notice and consent capture are not built yet (needed before the pilot).
