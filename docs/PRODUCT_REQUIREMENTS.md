# Product requirements

The authoritative requirements are in [MANIFEST.md](MANIFEST.md). Scope changes the project owner approved, and the MVP-A/MVP-B split, are in [APPROACH.md §3](APPROACH.md#3-scope) and [DECISIONS.md](DECISIONS.md).

## Delivered so far

| Milestone | User-facing capability |
|---|---|
| M1 | Sign in with a WhatsApp OTP (an account is created on first sign-in) or email/password with verification. Reset password. Create an organization (name, owner, city, state, contact). Switch between organizations. Sign out on this device or on all devices. Dashboard with an onboarding checklist. Read-only organization settings. |
| M2 | Add, edit, search, filter, archive and restore properties (type, address, PIN, amenities, optional external owner). Add units with rent and deposit in ₹, area, furnishing and status. Portfolio numbers on the dashboard. Team page: invite by mobile or email, share the link on WhatsApp, change roles, suspend, reactivate, remove. Assign property managers to specific properties. Editable organization settings. Property photos and documents are deferred (ADR-016). |
| M3 | Renters: add, edit, search, archive, see their tenancies. Tenancies: start from a unit or from scratch with a new or existing renter, prefilled rent and deposit, 11/12/24-month quick end dates and a first-bill preview; save as draft or activate. Unit status follows tenancies (reserved for upcoming, occupied once started). Overlapping tenancies on a unit are refused. Record or withdraw notice, renew, change rent with history, cancel with a reason, add or remove co-renters, timeline of every change. Dashboard checklist and a "needs attention" card. |
