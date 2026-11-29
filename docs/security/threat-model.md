# Threat model

Assets: tenant data, agent tokens, approval integrity, audit history, server credentials. There are no funds or signing keys in this system.

| Threat | Control | Tested | Residual risk |
| --- | --- | --- | --- |
| Cross-tenant read or write | RLS, no write grants, membership checks in functions, composite foreign keys | yes | New tables or functions must follow the same pattern |
| Privilege escalation | Role checks; owner-only ownership changes; last-owner guard | yes | Admins can manage other admins |
| Stolen agent token | Hash-only storage, scope, expiry (max 90 days), revocation, per-token limit, denial journal | yes | Valid until revoked or expired |
| Approval replay or tampering | Intent hash, policy version, expiry, one approval per simulation, immutable binding | yes | A future executor must re-check and consume approvals atomically |
| Forged audit events | No client insert; triggers block update, delete, truncate | yes | A database superuser can disable triggers; export logs elsewhere |
| Forged simulation result | Only service role records | yes | RPC provider is trusted for results |
| Signing or broadcast | No code path; signed transactions refused; RPC allowlist; database constraint | yes | — |
| XSS | React escaping, strict CSP, no HTML sinks (guard) | partly | Session token is readable by script if XSS occurred |
| Secret leakage | Server-only secrets, build refuses server keys, guard and gitleaks in CI, redacted logs | partly | Redaction is pattern based |
| Denial of service | Body limits, edge limiter, per-token and per-workspace simulation limits, workspace cap | partly | Edge limiter is per isolate; add Cloudflare rate-limit rules |
| Invite interception | One-time, hashed, 7 day, email-bound | yes | **Email confirmation must be enabled** in Supabase Auth |
| Account takeover | Supabase Auth, short sessions | no | **MFA is not enforced** |

Not yet done: independent review, penetration test, load test.
