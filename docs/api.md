# API

JSON only, 16 KiB maximum body. Errors: `{"error":{"code","message"}}`; every response has `x-correlation-id`, which also appears in audit events. Browser origins must be listed in `ALLOWED_ORIGINS`. Schemas: `packages/shared/src/schemas.ts`.

## User session (`Authorization: Bearer <Supabase JWT>`)

| Method and path | Role |
| --- | --- |
| `GET/POST /api/workspaces` | signed in (5 workspaces per user) |
| `GET /api/workspaces/:id` (full snapshot) | member |
| `PATCH /api/workspaces/:id` | admin |
| `POST /api/workspaces/:id/invites`, `POST /api/invites/accept` | admin; invitee |
| `PUT /api/workspaces/:id/members/:user` (`role: null` removes) | admin; owner for ownership |
| `POST /api/agents`, `PATCH /api/workspaces/:id/agents/:agent` | admin |
| `POST /api/workspaces/:id/agents/:agent/status` | operator; admin to revoke |
| `PUT /api/workspaces/:id/agents/:agent/policy` | admin |
| `GET /api/agent-tokens?workspace_id=`, `POST /api/agent-tokens`, `DELETE /api/workspaces/:id/agent-tokens/:token` | admin |
| `POST /api/workspaces/:id/opportunities/:opp/dismiss` | operator |
| `POST /api/simulations` (needs `idempotency_key`) | operator |
| `POST /api/approvals` | operator |
| `POST /api/approvals/:id/decision` (must echo `intent_hash`) | admin or owner |
| `GET /api/audit?workspace_id=&limit=&before=&action=&actor=` | member |
| `GET /api/platform/workspaces`, `POST /api/platform/workspaces/:id/status`, `POST /api/platform/simulations` | platform admin |

"admin" includes owner; "operator" includes admin and owner.

## External agent (`Authorization: Bearer sr_agt_…`)

| Method and path | Scope |
| --- | --- |
| `POST /api/agent-events` `{type, message}` | `events:write` |
| `GET /api/agent/opportunities` | `observe:read` |
| `POST /api/agent/simulations` `{idempotency_key, opportunity_id?, intent}` | `simulate:run` |

The agent must be active. Per-token rate limit comes from its policy.

## Trusted ingestion (`x-ingest-secret`)

`POST /api/opportunities/ingest`. Deduplicated on `(workspace_id, dedupe_key)`. Score, risk and confidence are computed by the server.

```sh
curl -X POST "$API/api/opportunities/ingest" -H "x-ingest-secret: $INGEST_SECRET" -H 'content-type: application/json' -d '{
 "workspace_id":"…","dedupe_key":"sample-1","source":"manual","strategy":"arbitrage","summary":"Sample","synthetic":true,
 "observed_at":"2026-01-01T00:00:00Z","ttl_seconds":600,"value_min_lamports":0,"value_max_lamports":1000,
 "features":{"liquidity_usd":100000,"price_move_bps":20,"compute_units_estimate":100000,"program_count":2,"age_seconds":2}}'
```
(Use the current time for `observed_at`, otherwise the signal arrives already expired.)

`GET /api/health` needs no auth.
