-- STONE RAIL 0003: functions called with a signed-in user's JWT.
create or replace function private.require_user()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'sign in required' using errcode = '42501'; end if;
  return v;
end $$;

-- Raises unless the caller holds one of the roles in an ACTIVE workspace.
create or replace function private.require_role(p_ws uuid, p_roles public.workspace_role[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_user();
  if not private.has_role(p_ws, p_roles) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  -- row lock serialises concurrent workflow mutations (e.g. last-owner checks)
  perform 1 from public.workspaces where id = p_ws and status = 'active' for update;
  if not found then raise exception 'workspace is not active' using errcode = '42501'; end if;
end $$;

create or replace function private.invalidate_approvals(p_ws uuid, p_agent uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    update public.execution_approvals a set status = 'invalidated', decided_at = now()
    from public.simulations s
    where a.workspace_id = p_ws and s.id = a.simulation_id and s.agent_id = p_agent
      and a.status in ('pending','approved')
    returning a.id
  loop
    perform private.audit(p_ws, 'approval.invalidated', 'approval', r.id::text, 'success', jsonb_build_object('reason', p_reason));
  end loop;
end $$;

create or replace function public.create_workspace(p_name text, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext(v_user::text));
  if (select count(*) from public.workspaces where created_by = v_user) >= 5 then
    raise exception 'workspace limit reached' using errcode = '22023';
  end if;
  insert into public.workspaces(name, slug, created_by) values (btrim(p_name), p_slug, v_user) returning id into v_id;
  insert into public.workspace_members(workspace_id, user_id, email, role)
    values (v_id, v_user, coalesce(auth.jwt() ->> 'email', ''), 'owner');
  perform private.audit(v_id, 'workspace.created', 'workspace', v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.list_my_workspaces()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'slug', w.slug, 'status', w.status, 'role', m.role) order by w.name), '[]'::jsonb)
  from public.workspaces w join public.workspace_members m on m.workspace_id = w.id and m.user_id = auth.uid();
$$;

-- SECURITY INVOKER: every row returned here has passed RLS.
create or replace function public.workspace_snapshot(p_ws uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v jsonb;
begin
  if not private.is_member(p_ws) then raise exception 'permission denied' using errcode = '42501'; end if;
  select jsonb_build_object(
    'workspace', (select jsonb_build_object('id', w.id, 'name', w.name, 'slug', w.slug, 'status', w.status, 'role', m.role)
      from public.workspaces w join public.workspace_members m on m.workspace_id = w.id and m.user_id = auth.uid() where w.id = p_ws),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'email', email, 'role', role) order by created_at), '[]') from public.workspace_members where workspace_id = p_ws),
    'agents', (select coalesce(jsonb_agg(to_jsonb(a) - 'workspace_id' - 'owner_user_id' - 'updated_at' order by a.created_at), '[]') from public.agents a where a.workspace_id = p_ws),
    'policies', (select coalesce(jsonb_agg(to_jsonb(p) - 'workspace_id' - 'created_by' - 'id'), '[]') from public.agent_policies p where p.workspace_id = p_ws and p.enabled),
    'agent_events', (select coalesce(jsonb_agg(to_jsonb(e) - 'workspace_id' order by e.id desc), '[]') from (select * from public.agent_events where workspace_id = p_ws order by id desc limit 50) e),
    'opportunities', (select coalesce(jsonb_agg((to_jsonb(o) - 'workspace_id' - 'dedupe_key') || jsonb_build_object('status', case when o.status = 'open' and o.expires_at <= now() then 'expired' else o.status end) order by o.observed_at desc), '[]')
      from (select * from public.mev_opportunities where workspace_id = p_ws order by observed_at desc limit 100) o),
    'simulations', (select coalesce(jsonb_agg(to_jsonb(s) - 'workspace_id' - 'idempotency_key' - 'requested_by' order by s.created_at desc), '[]')
      from (select * from public.simulations where workspace_id = p_ws order by created_at desc limit 50) s),
    'approvals', (select coalesce(jsonb_agg((to_jsonb(x) - 'workspace_id') || jsonb_build_object('status', case when x.status in ('pending','approved') and x.expires_at <= now() then 'expired' else x.status::text end) order by x.created_at desc), '[]')
      from (select * from public.execution_approvals where workspace_id = p_ws order by created_at desc limit 50) x),
    'execution_enabled', (select execution_enabled from public.platform_settings)
  ) into v;
  return v;
end $$;

create or replace function public.list_audit(p_ws uuid, p_limit integer default 50, p_before bigint default null, p_action text default null, p_actor uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not private.is_member(p_ws) then raise exception 'permission denied' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(e) - 'workspace_id' order by e.id desc), '[]') from (
    select * from public.audit_events a where a.workspace_id = p_ws
      and (p_before is null or a.id < p_before)
      and (p_action is null or strpos(a.action, p_action) > 0)
      and (p_actor is null or a.actor_id = p_actor)
    order by a.id desc limit least(greatest(coalesce(p_limit, 50), 1), 100)) e);
end $$;

create or replace function public.update_workspace(p_ws uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  update public.workspaces set name = btrim(p_name) where id = p_ws;
  perform private.audit(p_ws, 'workspace.updated', 'workspace', p_ws::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.create_invite(p_ws uuid, p_email text, p_role public.workspace_role)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text := encode(extensions.gen_random_bytes(24), 'hex'); v_id uuid;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  if p_role = 'owner' then raise exception 'owners cannot be invited' using errcode = '22023'; end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  insert into public.workspace_invites(workspace_id, email, role, code_hash, expires_at, created_by)
    values (p_ws, lower(p_email), p_role, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), now() + interval '7 days', auth.uid())
    returning id into v_id;
  perform private.audit(p_ws, 'member.invited', 'invite', v_id::text, 'success', jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true, 'code', v_code);
end $$;

create or replace function public.accept_invite(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.require_user(); i public.workspace_invites;
begin
  select * into i from public.workspace_invites
    where code_hash = encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex') for update;
  if i.id is null or i.accepted_at is not null or i.expires_at <= now()
     or i.email <> lower(coalesce(auth.jwt() ->> 'email', ''))
     or not exists (select 1 from public.workspaces where id = i.workspace_id and status = 'active') then
    raise exception 'invite is invalid or expired' using errcode = '22023';
  end if;
  insert into public.workspace_members(workspace_id, user_id, email, role, invited_by)
    values (i.workspace_id, v_user, i.email, i.role, i.created_by) on conflict do nothing;
  update public.workspace_invites set accepted_at = now() where id = i.id;
  perform private.audit(i.workspace_id, 'member.joined', 'member', v_user::text, 'success', jsonb_build_object('role', i.role));
  return jsonb_build_object('ok', true, 'id', i.workspace_id);
end $$;

-- p_role null removes the member.
create or replace function public.set_member_role(p_ws uuid, p_user uuid, p_role public.workspace_role)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_old public.workspace_role;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  select role into v_old from public.workspace_members where workspace_id = p_ws and user_id = p_user for update;
  if v_old is null then raise exception 'member not found' using errcode = 'P0002'; end if;
  if (v_old = 'owner' or p_role = 'owner') and not private.has_role(p_ws, array['owner']::public.workspace_role[]) then
    raise exception 'only an owner can change ownership' using errcode = '42501';
  end if;
  if v_old = 'owner' and p_role is distinct from 'owner'::public.workspace_role
     and (select count(*) from public.workspace_members where workspace_id = p_ws and role = 'owner') = 1 then
    raise exception 'a workspace must keep one owner' using errcode = '22023';
  end if;
  if p_role is null then
    delete from public.workspace_members where workspace_id = p_ws and user_id = p_user;
    perform private.audit(p_ws, 'member.removed', 'member', p_user::text);
  else
    update public.workspace_members set role = p_role where workspace_id = p_ws and user_id = p_user;
    perform private.audit(p_ws, 'member.role_changed', 'member', p_user::text, 'success', jsonb_build_object('from', v_old, 'to', p_role));
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.create_agent(p_ws uuid, p_name text, p_kind public.agent_kind, p_purpose text, p_environment text, p_capabilities text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  if (select count(*) from public.agents where workspace_id = p_ws and status <> 'revoked') >= 50 then
    raise exception 'agent limit reached' using errcode = '22023';
  end if;
  insert into public.agents(workspace_id, name, kind, purpose, environment, capabilities, owner_user_id)
    values (p_ws, btrim(p_name), p_kind, coalesce(p_purpose, ''), p_environment, coalesce(p_capabilities, '{}'), auth.uid())
    returning id into v_id;
  insert into public.agent_policies(workspace_id, agent_id, version, created_by) values (p_ws, v_id, 1, auth.uid());
  perform private.audit(p_ws, 'agent.created', 'agent', v_id::text, 'success', jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.update_agent(p_ws uuid, p_agent uuid, p_name text, p_purpose text, p_capabilities text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  update public.agents set name = btrim(p_name), purpose = coalesce(p_purpose, ''), capabilities = p_capabilities, updated_at = now()
    where workspace_id = p_ws and id = p_agent and status <> 'revoked';
  if not found then raise exception 'agent not found or revoked' using errcode = 'P0002'; end if;
  perform private.audit(p_ws, 'agent.updated', 'agent', p_agent::text, 'success', jsonb_build_object('capabilities', p_capabilities));
  return jsonb_build_object('ok', true);
end $$;

-- Operators may pause/resume. Only owner/admin may revoke. Revocation is terminal.
create or replace function public.set_agent_status(p_ws uuid, p_agent uuid, p_status public.agent_status)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_old public.agent_status;
begin
  if p_status = 'revoked' then
    perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  else
    perform private.require_role(p_ws, array['owner','admin','operator']::public.workspace_role[]);
  end if;
  if p_status not in ('active','paused','revoked') then raise exception 'unsupported status' using errcode = '22023'; end if;
  select status into v_old from public.agents where workspace_id = p_ws and id = p_agent for update;
  if v_old is null then raise exception 'agent not found' using errcode = 'P0002'; end if;
  if v_old = 'revoked' then raise exception 'agent is revoked' using errcode = '22023'; end if;
  update public.agents set status = p_status, updated_at = now() where id = p_agent;
  if p_status = 'revoked' then
    update public.external_agent_tokens set revoked_at = now() where agent_id = p_agent and revoked_at is null;
    perform private.invalidate_approvals(p_ws, p_agent, 'agent_revoked');
  end if;
  perform private.audit(p_ws, 'agent.' || p_status::text, 'agent', p_agent::text, 'success', jsonb_build_object('from', v_old));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.set_agent_policy(p_ws uuid, p_agent uuid, p_allowed_actions text[], p_max_rpm integer,
  p_program_ids text[], p_max_notional bigint, p_owner_threshold bigint, p_ttl integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_version integer;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  perform 1 from public.agents where workspace_id = p_ws and id = p_agent and status <> 'revoked' for update;
  if not found then raise exception 'agent not found or revoked' using errcode = 'P0002'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.agent_policies where agent_id = p_agent;
  update public.agent_policies set enabled = false where agent_id = p_agent and enabled;
  insert into public.agent_policies(workspace_id, agent_id, version, allowed_actions, max_requests_per_minute, allowed_program_ids,
      max_notional_lamports, owner_approval_threshold_lamports, approval_ttl_seconds, created_by)
    values (p_ws, p_agent, v_version, p_allowed_actions, p_max_rpm, p_program_ids, p_max_notional, p_owner_threshold, p_ttl, auth.uid());
  perform private.invalidate_approvals(p_ws, p_agent, 'policy_changed');
  perform private.audit(p_ws, 'policy.updated', 'agent', p_agent::text, 'success', jsonb_build_object('version', v_version));
  return jsonb_build_object('ok', true, 'version', v_version);
end $$;

-- The plaintext token is returned exactly once and never stored.
create or replace function public.issue_agent_token(p_ws uuid, p_agent uuid, p_label text, p_scopes text[], p_ttl_days integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_token text; v_id uuid; a public.agents; v_expires timestamptz;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  select * into a from public.agents where workspace_id = p_ws and id = p_agent for update;
  if a.id is null then raise exception 'agent not found' using errcode = 'P0002'; end if;
  if a.kind <> 'external' or a.status = 'revoked' then raise exception 'tokens require a non-revoked external agent' using errcode = '22023'; end if;
  if p_ttl_days is null or p_ttl_days not between 1 and 90 then raise exception 'ttl must be 1-90 days' using errcode = '22023'; end if;
  if p_scopes is null or not p_scopes <@ a.capabilities then raise exception 'scopes exceed agent capabilities' using errcode = '22023'; end if;
  v_token := 'sr_agt_' || encode(extensions.gen_random_bytes(32), 'hex');
  v_expires := now() + make_interval(days => p_ttl_days);
  insert into public.external_agent_tokens(workspace_id, agent_id, label, token_hash, scopes, expires_at, created_by)
    values (p_ws, p_agent, p_label, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_scopes, v_expires, auth.uid())
    returning id into v_id;
  perform private.audit(p_ws, 'token.issued', 'token', v_id::text, 'success', jsonb_build_object('agent_id', p_agent, 'scopes', p_scopes));
  return jsonb_build_object('ok', true, 'id', v_id, 'token', v_token, 'expires_at', v_expires);
end $$;

create or replace function public.list_agent_tokens(p_ws uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_ws, array['owner','admin']::public.workspace_role[]) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'agent_id', agent_id, 'label', label, 'scopes', scopes,
    'expires_at', expires_at, 'last_used_at', last_used_at, 'revoked_at', revoked_at) order by created_at desc), '[]')
    from public.external_agent_tokens where workspace_id = p_ws);
end $$;

create or replace function public.revoke_agent_token(p_ws uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  update public.external_agent_tokens set revoked_at = now() where workspace_id = p_ws and id = p_token and revoked_at is null;
  if not found then raise exception 'active token not found' using errcode = 'P0002'; end if;
  perform private.audit(p_ws, 'token.revoked', 'token', p_token::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.dismiss_opportunity(p_ws uuid, p_opportunity uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_ws, array['owner','admin','operator']::public.workspace_role[]);
  update public.mev_opportunities set status = 'dismissed' where workspace_id = p_ws and id = p_opportunity and status = 'open';
  if not found then raise exception 'open opportunity not found' using errcode = 'P0002'; end if;
  perform private.audit(p_ws, 'opportunity.dismissed', 'opportunity', p_opportunity::text);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.create_approval(p_ws uuid, p_simulation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.simulations; p public.agent_policies; v_id uuid; v_status public.agent_status;
begin
  perform private.require_role(p_ws, array['owner','admin','operator']::public.workspace_role[]);
  select * into s from public.simulations where workspace_id = p_ws and id = p_simulation;
  if s.id is null then raise exception 'simulation not found' using errcode = 'P0002'; end if;
  -- idempotent: a repeat request returns the existing approval
  select id into v_id from public.execution_approvals where workspace_id = p_ws and simulation_id = s.id;
  if v_id is not null then return jsonb_build_object('ok', true, 'id', v_id, 'replayed', true); end if;
  select * into p from public.agent_policies where agent_id = s.agent_id and enabled;
  select status into v_status from public.agents where id = s.agent_id;
  if s.status <> 'passed' or p.version is distinct from s.policy_version or v_status <> 'active'
     or not ('request_approval' = any(p.allowed_actions)) or s.created_at < now() - interval '15 minutes' then
    perform private.audit(p_ws, 'approval.requested', 'simulation', s.id::text, 'denied');
    return jsonb_build_object('ok', false, 'code', 'approval_not_allowed',
      'message', 'Needs a passed simulation under 15 minutes old, an active agent and a current policy that allows approval requests.');
  end if;
  insert into public.execution_approvals(workspace_id, simulation_id, intent_hash, policy_version, policy_snapshot, requested_action, requested_by, expires_at)
    values (p_ws, s.id, s.intent_hash, p.version, to_jsonb(p) - 'workspace_id' - 'created_by' - 'id', s.action, auth.uid(),
            now() + make_interval(secs => p.approval_ttl_seconds))
    returning id into v_id;
  perform private.audit(p_ws, 'approval.requested', 'approval', v_id::text, 'success', jsonb_build_object('intent_hash', s.intent_hash));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.decide_approval(p_ws uuid, p_approval uuid, p_decision text, p_intent_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.execution_approvals; s public.simulations; v_version integer; v_status public.agent_status; v_fail text;
begin
  perform private.require_role(p_ws, array['owner','admin']::public.workspace_role[]);
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'invalid decision' using errcode = '22023'; end if;
  select * into a from public.execution_approvals where workspace_id = p_ws and id = p_approval for update;
  if a.id is null then raise exception 'approval not found' using errcode = 'P0002'; end if;
  if a.status <> 'pending' then return jsonb_build_object('ok', false, 'code', 'already_decided', 'message', 'This approval has already been resolved.'); end if;
  select * into s from public.simulations where id = a.simulation_id;
  select version into v_version from public.agent_policies where agent_id = s.agent_id and enabled;
  select status into v_status from public.agents where id = s.agent_id;
  if a.expires_at <= now() then v_fail := 'expired';
  elsif p_intent_hash is distinct from a.intent_hash then v_fail := 'intent_mismatch';
  elsif v_version is distinct from a.policy_version then v_fail := 'policy_changed';
  elsif p_decision = 'approved' and v_status <> 'active' then v_fail := 'agent_not_active';
  elsif p_decision = 'approved' and s.notional_lamports > (a.policy_snapshot ->> 'owner_approval_threshold_lamports')::bigint
        and not private.has_role(p_ws, array['owner']::public.workspace_role[]) then v_fail := 'owner_required';
  end if;
  if v_fail is not null then
    if v_fail = 'expired' then update public.execution_approvals set status = 'expired', decided_at = now() where id = a.id;
    elsif v_fail = 'policy_changed' then update public.execution_approvals set status = 'invalidated', decided_at = now() where id = a.id;
    end if;
    perform private.audit(p_ws, 'approval.decision', 'approval', a.id::text, 'denied', jsonb_build_object('reason', v_fail));
    return jsonb_build_object('ok', false, 'code', v_fail, 'message', 'Decision refused: ' || replace(v_fail, '_', ' ') || '.');
  end if;
  update public.execution_approvals set status = p_decision::public.approval_status, reviewer_id = auth.uid(), decided_at = now() where id = a.id;
  perform private.audit(p_ws, 'approval.' || p_decision, 'approval', a.id::text, 'success', jsonb_build_object('intent_hash', a.intent_hash, 'executed', false));
  return jsonb_build_object('ok', true, 'executed', false);
end $$;

-- Platform owner operations. Platform admins get no tenant data access.
create or replace function private.require_platform_admin()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = auth.uid()) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end $$;

create or replace function public.platform_list_workspaces()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  perform private.audit(null, 'platform.workspaces_listed', 'platform', null);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'slug', slug, 'status', status) order by name), '[]') from public.workspaces);
end $$;

create or replace function public.platform_set_workspace_status(p_ws uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.workspaces set status = p_status where id = p_ws;
  if not found then raise exception 'workspace not found' using errcode = 'P0002'; end if;
  perform private.audit(p_ws, 'platform.workspace_status', 'workspace', p_ws::text, 'success', jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end $$;

-- Emergency switch for all simulation activity.
create or replace function public.platform_set_simulations(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.platform_settings set simulations_enabled = p_enabled, updated_at = now() where id;
  perform private.audit(null, 'platform.simulations_switch', 'platform', null, 'success', jsonb_build_object('enabled', p_enabled));
  return jsonb_build_object('ok', true);
end $$;
