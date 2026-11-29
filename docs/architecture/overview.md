# Architecture

```
Browser ──> Cloudflare Pages (static)
   │  sign-in ──> Supabase Auth
   └─ API ──> Cloudflare Worker ──> Supabase PostgREST /rpc ──> Postgres (RLS + functions)
External agent ──> Worker ──┘            └──> Solana RPC (read and simulate only)
```

## Boundaries

| Layer | Trust | Notes |
| --- | --- | --- |
| Browser | Untrusted | Holds only the anon key and the user session (sessionStorage). UI role checks are hints. |
| Worker | Application boundary | Validates input, limits size and rate, parses transactions, calls database functions. |
| Postgres | Authority | Decides membership, role, scope, policy, approval state; writes audit events. |
| Solana RPC | External | Method allowlist; no send method. |
| Execution | Absent | Would be a separate service with an isolated signer. |

## Decisions

- **Trusted workflows are Postgres functions**, not Supabase Edge Functions. Each mutation and its audit event commit in one transaction and are testable against plain Postgres. The Worker provides the HTTP layer.
- **User requests run as the user.** The Worker forwards the user's JWT. The service role is used only for agent calls, ingestion and recording simulations.
- **No client table writes.** `authenticated` has `select` only, filtered by RLS.
- **Refusals are returned, not raised**, where they must be audited (`{ok:false, code}`), because a raised error would roll back the audit row. Plain authorisation errors raise and are not journalled.
- **Static React build** with esbuild instead of Next.js (see gap analysis).

## Rules worth knowing

- Intent hash = SHA-256 of canonical JSON of workspace, agent, action, cluster, transaction bytes and declared exposure.
- Exposure = the larger of declared lamports and what System Program instructions move. **Token (SPL) and program-internal value is not measured**; the program allowlist is the control for that.
- Simulations are immutable. One approval per simulation, ever. Requests require a passed simulation under 15 minutes old.
- A policy change or agent revocation invalidates pending and approved approvals.
- Exposure above the owner threshold needs an owner's decision.
- Roles: owner (all), admin (all but ownership), operator (pause/resume, dismiss, simulate, request), viewer (read). Platform admins manage workspace status and the simulation switch but cannot read tenant data.
- Policy "allowed actions" gate agents' `observe` and `simulate` calls, user-run simulations and approval requests.

## Scoring

`rules-1`: liquidity 30%, price movement 25%, compute 15%, program count 10%, freshness 20%. Confidence reflects data quality only. Neither is a profit or landing probability. Change the weights only with a new version label.
