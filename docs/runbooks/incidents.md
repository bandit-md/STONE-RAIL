# Incident runbooks

## Revoke an agent token
Settings → External agent tokens → Revoke (immediate). To stop an agent entirely, revoke the agent (permanent). Review `agent.*` audit events.

## Account compromise
1. Disable or sign out the user in Supabase Auth.
2. An owner removes the membership.
3. Revoke tokens they issued; review audit events filtered by that actor.
4. Rotate the password and enrol MFA before restoring access. An access token already issued stays valid until it expires (1 hour), but removing the membership cuts tenant access immediately.

## Server secret leaked
Rotate in Supabase (service key) or generate a new `INGEST_SECRET` or RPC key, `wrangler secret put`, redeploy, review logs.

## Emergency stop
A platform admin disables simulations: `POST /api/platform/simulations {"enabled":false}`. Suspend one tenant: `POST /api/platform/workspaces/:id/status {"status":"suspended"}`; this blocks writes, agent calls and simulations while members keep read access. Execution does not exist.

## Backup and restore
1. `supabase db dump -f schema.sql` and `supabase db dump --data-only -f data.sql` on a schedule; store encrypted. Auth users need the provider backup.
2. Restore into a **new** project, apply migrations, load data, run the acceptance checklist, then repoint the Worker.
3. Drill quarterly and record time taken. Free tiers may not include automated backups.

## Incident handling
Record the timeline, contain, preserve audit data, rotate credentials, notify affected workspace owners, write a follow-up with fixes.
