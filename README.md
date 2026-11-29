# STONE RAIL

Multi-tenant control plane for Solana-facing AI agents and MEV research: workspaces and roles, agent registry and scoped tokens, explainable opportunity scoring, transaction simulation, human approvals and an append-only audit journal.

**Execution is not implemented.** There is no signer, key custody or broadcast path, and the database refuses to enable execution.

## Layout

| Path | Contents |
| --- | --- |
| `apps/web` | React console and public showcase (static build for Cloudflare Pages) |
| `apps/edge-api` | Cloudflare Worker API |
| `packages/shared` | Domain types, Zod schemas, hashing, scoring, redaction |
| `packages/chain-adapter` | Read-only Solana RPC, unsigned transaction inspection, simulators |
| `packages/agent-gateway` | Agent token handling and edge rate limiting |
| `packages/ui` | Design tokens and components |
| `supabase/migrations` | Schema, RLS, grants and workflow functions |
| `tests` | Unit, database, API and browser tests |
| `docs` | Architecture, API, threat model, runbooks, gap analysis |

## Run it

Needs Node 22+ and pnpm 10.

```sh
pnpm install
pnpm build && pnpm preview     # demo at http://127.0.0.1:4173
```

The demo uses synthetic data held in the browser. It needs no accounts or services.

## Test it

```sh
pnpm typecheck
pnpm lint          # repository guard: secrets, unsafe sinks, signing code
pnpm test          # unit
pnpm test:db       # needs local PostgreSQL binaries (initdb, pg_ctl, psql); set PG_BIN if not found
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e      # needs PostgreSQL and Chromium
pnpm check         # everything above except the browser download
```

Database and signed-in browser tests run the real migrations on a throwaway PostgreSQL cluster. Supabase Auth and PostgREST are replaced by a small test double (`tests/support`), so run the staging checklist in [deployment](docs/runbooks/deployment.md) before trusting a real project.

## Connect Supabase and Cloudflare

Follow [docs/runbooks/deployment.md](docs/runbooks/deployment.md).

## Documentation

- [Architecture](docs/architecture/overview.md)
- [API](docs/api.md)
- [Threat model](docs/security/threat-model.md)
- [Incident runbooks](docs/runbooks/incidents.md)
- [Gap analysis and release status](docs/gap-analysis.md)
