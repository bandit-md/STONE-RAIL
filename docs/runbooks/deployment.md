# Deployment and rollback

Use separate Supabase projects and Cloudflare environments for staging and production. Start each from a **new, empty** Supabase project: migration 0004 revokes execute on all functions in `public`.

## Database
1. `supabase link --project-ref <ref>` then `supabase db push`.
2. Auth settings: enable email confirmation, minimum password length 12, set the site URL, configure SMTP, enable MFA enrolment for staff accounts.
3. Keep the exposed API schema to `public` (never `private`).
4. First platform admin, in the SQL editor: `insert into public.platform_admins(user_id) values ('<auth user id>');`
5. Run the Supabase security advisors and resolve findings.

## Worker
1. Edit the matching `[env.*.vars]` block in `apps/edge-api/wrangler.toml`.
2. From `apps/edge-api`: `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env staging` (also `INGEST_SECRET`, 32+ random characters; `SOLANA_RPC_URL` if used).
3. `npx wrangler deploy --env staging`.
4. For real devnet simulation set `SIMULATION_ADAPTER = "rpc"`.

## Web console
Workers Builds (Git integration): root directory `/`, no build command needed, deploy command `npx wrangler deploy`. The root `wrangler.toml` builds the console and uploads `apps/web/dist`. Its `name` should match the Cloudflare project. Set the production branch to one that contains the code.

For a connected (not demo-only) console, set the variables in `.env.example` as **build** variables.

Pages also works: build command `pnpm install && pnpm build`, output `apps/web/dist`.

## Staging acceptance checklist
- [ ] `GET /api/health` returns `execution_enabled:false`
- [ ] Sign up, confirm email, create a workspace
- [ ] Second account sees none of it; invite it as viewer and confirm read-only
- [ ] Issue a token, call `/api/agent-events`, revoke, confirm 401
- [ ] Simulate, request, approve; check the audit journal and correlation IDs
- [ ] Switch to the RPC adapter and simulate on devnet
- [ ] Restore drill completed (see incidents)
- [ ] Owner sign-off recorded before production

## Rollback
- Web console: roll back to the previous deployment in the dashboard.
- Worker: `npx wrangler rollback --env <env>`.
- Database: migrations are forward-only. Back up before pushing; fix with a new migration, or restore the backup.
