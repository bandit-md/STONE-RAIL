-- STONE RAIL 0004: trusted-server functions (service_role only) and function grants.

-- Verifies hash, revocation, expiry, workspace, agent status, scope, policy and rate limit.
create or replace function private.check_agent(p_hash text, p_scope text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.external_agent_tokens; a public.agents; p public.agent_policies; v_code text;
        v_action text := case p_scope when 'observe:read' then 'observe' when 'simulate:run' then 'simulate' else null end;
begin
  select * into t from public.external_agent_tokens where token_hash = p_hash for update;
  if t.id is null then return jsonb_build_object('ok', false, 'code', 'invalid_token'); end if;
  select * into a from public.agents where id = t.agent_id;
  select * into p from public.agent_policies where agent_id = t.agent_id and enabled;
  if t.revoked_at is not null then v_code := 'invalid_token';
  elsif t.expires_at <= now() then v_code := 'invalid_token';
  elsif not exists (select 1 from public.workspaces where id = t.workspace_id and status = 'active') then v_code := 'workspace_inactive';
  elsif a.status <> 'active' then v_code := 'agent_not_active';
  elsif not (p_scope = any(t.scopes) and p_scope = any(a.capabilities)) then v_code := 'scope_denied';
  elsif p.id is null or (v_action is not null and not v_action = any(p.allowed_actions)) then v_code := 'policy_denied';
  elsif t.window_started_at > now() - interval '1 minute' and t.window_count >= p.max_requests_per_minute then v_code := 'rate_limited';
  end if;
  if v_code is not null then
    -- cap denial logging so a stolen token cannot flood the journal
    if (select count(*) from public.audit_events where workspace_id = t.workspace_id and action = 'agent.denied'
        and object_id = t.agent_id::text and created_at > now() - interval '1 minute') < 10 then
      perform private.audit(t.workspace_id, 'agent.denied', 'agent', t.agent_id::text, 'denied',
        jsonb_build_object('reason', v_code, 'scope', p_scope), t.agent_id, 'agent');
    end if;
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;
  update public.external_agent_tokens set last_used_at = now(),
      window_started_at = case when window_started_at > now() - interval '1 minute' then window_started_at else now() end,
      window_count = case when window_started_at > now() - interval '1 minute' then window_count + 1 else 1 end
    where id = t.id;
  update public.agents set last_seen_at = now() where id = a.id;
  return jsonb_build_object('ok', true, 'workspace_id', t.workspace_id, 'agent_id', t.agent_id);
end $$;

create or replace function public.agent_record_event(p_hash text, p_type text, p_message text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c jsonb := private.check_agent(p_hash, 'events:write');
begin
  if not (c ->> 'ok')::boolean then return c; end if;
  insert into public.agent_events(workspace_id, agent_id, event_type, message)
    values ((c ->> 'workspace_id')::uuid, (c ->> 'agent_id')::uuid, p_type, coalesce(p_message, ''));
  if p_type <> 'heartbeat' then
    perform private.audit((c ->> 'workspace_id')::uuid, 'agent.event', 'agent', c ->> 'agent_id', 'success',
      jsonb_build_object('type', p_type), (c ->> 'agent_id')::uuid, 'agent');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.agent_list_opportunities(p_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c jsonb := private.check_agent(p_hash, 'observe:read');
begin
  if not (c ->> 'ok')::boolean then return c; end if;
  return jsonb_build_object('ok', true, 'opportunities', (select coalesce(jsonb_agg(to_jsonb(o) - 'workspace_id' - 'dedupe_key' order by o.observed_at desc), '[]')
    from (select * from public.mev_opportunities where workspace_id = (c ->> 'workspace_id')::uuid and status = 'open' and expires_at > now()
          order by observed_at desc limit 50) o));
end $$;

create or replace function public.agent_authorize_simulation(p_hash text)
returns jsonb language sql security definer set search_path = '' as $$
  select private.check_agent(p_hash, 'simulate:run');
$$;

create or replace function public.ingest_opportunity(p_ws uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform 1 from public.workspaces where id = p_ws and status = 'active';
  if not found then raise exception 'workspace not found' using errcode = 'P0002'; end if;
  insert into public.mev_opportunities(workspace_id, dedupe_key, source, strategy, summary, observed_at, expires_at, score, risk,
      confidence, value_min_lamports, value_max_lamports, features, synthetic)
    values (p_ws, p ->> 'dedupe_key', p ->> 'source', p ->> 'strategy', p ->> 'summary', (p ->> 'observed_at')::timestamptz,
      (p ->> 'expires_at')::timestamptz, (p ->> 'score')::int, p ->> 'risk', (p ->> 'confidence')::numeric,
      (p ->> 'value_min_lamports')::bigint, (p ->> 'value_max_lamports')::bigint, p -> 'features', (p ->> 'synthetic')::boolean)
    on conflict (workspace_id, dedupe_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.mev_opportunities where workspace_id = p_ws and dedupe_key = p ->> 'dedupe_key';
    return jsonb_build_object('ok', true, 'id', v_id, 'replayed', true);
  end if;
  perform private.audit(p_ws, 'opportunity.ingested', 'opportunity', v_id::text, 'success', '{}', null, 'system');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Policy decision point for simulations. p_user is the verified user id, or null for an agent.
create or replace function private.simulation_denial(p_ws uuid, p_user uuid, p_agent uuid, p_programs text[], p_notional bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.agents; p public.agent_policies;
begin
  if not exists (select 1 from public.platform_settings where simulations_enabled) then return 'simulations_disabled'; end if;
  if not exists (select 1 from public.workspaces where id = p_ws and status = 'active') then return 'workspace_inactive'; end if;
  if p_user is not null and not exists (select 1 from public.workspace_members where workspace_id = p_ws and user_id = p_user
      and role in ('owner','admin','operator')) then return 'role_denied'; end if;
  select * into a from public.agents where workspace_id = p_ws and id = p_agent;
  if a.id is null then return 'agent_not_found'; end if;
  if a.status <> 'active' then return 'agent_not_active'; end if;
  if not 'simulate:run' = any(a.capabilities) then return 'scope_denied'; end if;
  select * into p from public.agent_policies where agent_id = p_agent and enabled;
  if p.id is null or not 'simulate' = any(p.allowed_actions) then return 'policy_denied'; end if;
  if coalesce(cardinality(p_programs), 0) = 0 or not p_programs <@ p.allowed_program_ids then return 'program_not_allowed'; end if;
  if p_notional > p.max_notional_lamports then return 'exposure_exceeded'; end if;
  if (select count(*) from public.simulations where workspace_id = p_ws and created_at > now() - interval '1 minute') >= 30 then return 'rate_limited'; end if;
  return null;
end $$;

-- Called BEFORE any RPC traffic.
create or replace function public.simulation_precheck(p_ws uuid, p_user uuid, p_agent uuid, p_programs text[], p_notional bigint, p_idempotency text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text; s public.simulations; v_actor uuid := coalesce(p_user, p_agent);
begin
  if p_user is not null and not exists (select 1 from public.workspace_members where workspace_id = p_ws and user_id = p_user
      and role in ('owner','admin','operator')) then
    return jsonb_build_object('ok', false, 'code', 'role_denied');
  end if;
  select * into s from public.simulations where workspace_id = p_ws and idempotency_key = p_idempotency;
  if s.id is not null then
    if s.agent_id <> p_agent then return jsonb_build_object('ok', false, 'code', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'replay', to_jsonb(s) - 'workspace_id' - 'idempotency_key' - 'requested_by');
  end if;
  v_code := private.simulation_denial(p_ws, p_user, p_agent, p_programs, p_notional);
  if v_code is not null then
    if exists (select 1 from public.workspaces where id = p_ws) then
      perform private.audit(p_ws, 'simulation.denied', 'agent', p_agent::text, 'denied', jsonb_build_object('reason', v_code),
        v_actor, case when p_user is null then 'agent' else 'user' end);
    end if;
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.record_simulation(p_ws uuid, p_user uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_agent uuid := (p ->> 'agent_id')::uuid; v_programs text[]; v_code text; v_id uuid; v_version integer;
begin
  perform 1 from public.workspaces where id = p_ws for update;
  v_programs := array(select jsonb_array_elements_text(p -> 'program_ids'));
  select id into v_id from public.simulations where workspace_id = p_ws and idempotency_key = p ->> 'idempotency_key';
  if v_id is null then
    -- re-check: policy may have changed while the RPC call was in flight
    v_code := private.simulation_denial(p_ws, p_user, v_agent, v_programs, (p ->> 'notional_lamports')::bigint);
    select version into v_version from public.agent_policies where agent_id = v_agent and enabled;
    if v_code is not null then return jsonb_build_object('ok', false, 'code', v_code); end if;
    insert into public.simulations(workspace_id, agent_id, opportunity_id, policy_version, intent_hash, action, cluster, program_ids,
        notional_lamports, adapter, status, units_consumed, slot, error_class, logs_redacted, requested_by, idempotency_key)
      values (p_ws, v_agent, (p ->> 'opportunity_id')::uuid, v_version, p ->> 'intent_hash', p ->> 'action', p ->> 'cluster', v_programs,
        (p ->> 'notional_lamports')::bigint, p ->> 'adapter', p ->> 'status', (p ->> 'units_consumed')::bigint, (p ->> 'slot')::bigint,
        p ->> 'error_class', p -> 'logs_redacted', p_user, p ->> 'idempotency_key')
      returning id into v_id;
    perform private.audit(p_ws, 'simulation.recorded', 'simulation', v_id::text,
      case when p ->> 'status' = 'passed' then 'success' else 'failure' end,
      jsonb_build_object('intent_hash', p ->> 'intent_hash'),
      coalesce(p_user, v_agent), case when p_user is null then 'agent' else 'user' end);
  end if;
  return jsonb_build_object('ok', true, 'simulation', (select to_jsonb(s) - 'workspace_id' - 'idempotency_key' - 'requested_by' from public.simulations s where s.id = v_id));
end $$;

-- Function grants: default-deny, then allow explicitly.
revoke execute on all functions in schema public from public, anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('create_workspace','list_my_workspaces','workspace_snapshot','list_audit',
      'update_workspace','create_invite','accept_invite','set_member_role','create_agent','update_agent','set_agent_status',
      'set_agent_policy','issue_agent_token','list_agent_tokens','revoke_agent_token','dismiss_opportunity','create_approval',
      'decide_approval','platform_list_workspaces','platform_set_workspace_status','platform_set_simulations')
  loop execute format('grant execute on function %s to authenticated', f); end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('agent_record_event','agent_list_opportunities','agent_authorize_simulation',
      'ingest_opportunity','simulation_precheck','record_simulation')
  loop execute format('grant execute on function %s to service_role', f); end loop;
end $$;
