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
| Database row-level security | Planned as defence in depth | M6 |
| File upload abuse | Private R2 bucket, signed URLs, type and size limits | When uploads arrive |
| Security headers / CSP | | M6 |
| MFA for owners and platform admins | | M6 |

## Known limitations

- OTP codes are stored in plaintext for up to 5 minutes (Better Auth design).
- The WhatsApp sender is untested until the Meta Business account exists.
- Privacy notice and consent capture are not built yet (needed before the pilot).
