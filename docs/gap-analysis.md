# Gap analysis and release status

Compared against: Full Build Specification v1.0, Technology Stack v1.0, V2 Implementation Plan, Lite Paper, V2 demo HTML and V2 draft migration.

## Draft migration defects (reproduced on PostgreSQL 16, then replaced)

| Defect | Fix |
| --- | --- |
| Any signed-in user could create ownerless workspaces | Atomic `create_workspace` |
| An operator could insert an already approved approval | No client writes; checked functions |
| An operator could forge `system` audit events | Server-only, append-only journal |
| An admin could remove the owner and take ownership | Owner rules and last-owner guard |
| An admin could change the payload hash of an approval | Immutable binding trigger |
| Deleting a referenced agent failed (`set null` on `workspace_id`) | Agents are revoked, not deleted; restrict keys |

## Phase status (build specification §11)

| Phase | Status |
| --- | --- |
| 0 Foundation | Done. Lint is a repository guard, not ESLint |
| 1 Showcase | Done |
| 2 Tenant core | Code done, tested on plain PostgreSQL. **Not applied to a Supabase project** |
| 3 Agent control | Done in code |
| 4 Intelligence workflow | Done with fixture simulator; RPC adapter tested against mocks only. **No chain observation poller** |
| 5 Cloud deployment | Configuration and runbook only. **Nothing deployed** |
| 6 Hardening | Threat model and runbooks written. **No load test, restore drill or security review** |
| 7 Execution | Out of scope, not built |

## Differences from the recommended stack

Not used, because packages could not be installed in the build environment: Next.js, Tailwind, shadcn/Radix, Lucide, React Hook Form, TanStack Query and Table, Solana web3/Kit, Vitest, Playwright Test runner, ESLint, Wrangler.

In their place: React + esbuild, CSS variables, native elements, a small data hook, a JSON-RPC client and transaction parser, `node:test` with the Playwright library. React types come from a local shim (`apps/web/src/types`).

## Open items

- Commit a lockfile (`pnpm install`), then use `--frozen-lockfile` in CI.
- Require the CI checks through GitHub branch protection.
- Test migrations and API on a real Supabase project and with `wrangler dev`.
- Add `@types/react`, delete the shim, add ESLint.
- MFA enforcement for privileged roles.
- Supabase Realtime (the console has a Refresh button).
- Platform admin screens (API only today).
- Solana observation poller feeding `/api/opportunities/ingest`.
- Idempotency keys exist for simulations and ingestion; approval requests are naturally idempotent; other mutations have none.
- Plain authorisation errors (403) are not written to the audit journal.
- Monitoring and alerting (only structured error logs).
- Retention for `agent_events` and audit growth; audit export.
- Rejecting an approved record, and consuming approvals, belong to the future executor design.
