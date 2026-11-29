-- STONE RAIL 0002: helpers, RLS, grants and audit immutability.
create or replace function private.has_role(p_ws uuid, p_roles public.workspace_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m
    where m.workspace_id = p_ws and m.user_id = (select auth.uid()) and m.role = any(p_roles));
$$;

create or replace function private.is_member(p_ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_role(p_ws, enum_range(null::public.workspace_role));
$$;

create or replace function private.correlation_id()
returns uuid language plpgsql stable set search_path = '' as $$
declare v text;
begin
  v := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-correlation-id';
  return v::uuid;
exception when others then return null;
end $$;

create or replace function private.audit(
  p_ws uuid, p_action text, p_type text, p_object text,
  p_outcome text default 'success', p_meta jsonb default '{}'::jsonb,
  p_actor uuid default null, p_actor_type text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events(workspace_id, actor_id, actor_type, action, object_type, object_id, outcome, correlation_id, metadata_redacted)
  values (p_ws, coalesce(p_actor, (select auth.uid())),
          coalesce(p_actor_type, case when (select auth.uid()) is null then 'system' else 'user' end),
          p_action, p_type, p_object, p_outcome, private.correlation_id(), p_meta);
$$;

create or replace function private.immutable_row()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;

create trigger audit_no_change before update or delete on public.audit_events
  for each row execute function private.immutable_row();
create trigger audit_no_truncate before truncate on public.audit_events
  for each statement execute function private.immutable_row();
create trigger simulations_immutable before update or delete on public.simulations
  for each row execute function private.immutable_row();

-- Intent binding on approvals can never be rewritten, even by privileged code.
create or replace function private.approval_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.workspace_id, new.simulation_id, new.intent_hash, new.policy_version, new.policy_snapshot,
      new.requested_action, new.expires_at)
     is distinct from
     (old.workspace_id, old.simulation_id, old.intent_hash, old.policy_version, old.policy_snapshot,
      old.requested_action, old.expires_at) then
    raise exception 'approval binding is immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       old.status = 'pending' or (old.status = 'approved' and new.status in ('invalidated','expired'))) then
    raise exception 'approval already decided' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger approval_guard before update on public.execution_approvals
  for each row execute function private.approval_guard();

do $$
declare t text;
begin
  foreach t in array array['platform_admins','platform_settings','workspaces','workspace_members',
    'workspace_invites','agents','agent_policies','external_agent_tokens','agent_events',
    'mev_opportunities','simulations','execution_approvals','audit_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
  -- Members may read tenant data. There are NO client write policies or write grants:
  -- every mutation goes through a checked function.
  foreach t in array array['workspace_members','agents','agent_policies','agent_events',
    'mev_opportunities','simulations','execution_approvals','audit_events'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using (private.is_member(workspace_id))', t);
  end loop;
end $$;

grant select on public.workspaces to authenticated;
create policy members_read on public.workspaces for select to authenticated using (private.is_member(id));
grant select on public.platform_settings to authenticated;
create policy signed_in_read on public.platform_settings for select to authenticated using (true);
-- platform_admins, workspace_invites, external_agent_tokens: no client access at all.

grant usage on schema private to authenticated, service_role;
revoke execute on all functions in schema private from public;
grant execute on function private.has_role(uuid, public.workspace_role[]) to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
