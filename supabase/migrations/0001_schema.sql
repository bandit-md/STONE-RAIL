-- STONE RAIL 0001: tables, constraints and indexes.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

create type public.workspace_role as enum ('owner','admin','operator','viewer');
create type public.agent_kind as enum ('internal','external');
create type public.agent_status as enum ('draft','active','paused','revoked','error');
create type public.approval_status as enum ('pending','approved','rejected','expired','invalidated');

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Execution is structurally disabled: the CHECK must be removed by a reviewed migration.
create table public.platform_settings (
  id boolean primary key default true check (id),
  execution_enabled boolean not null default false check (execution_enabled = false),
  simulations_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.platform_settings default values;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  status text not null default 'active' check (status in ('active','suspended','closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  role public.workspace_role not null default 'viewer',
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  email text not null,
  role public.workspace_role not null check (role <> 'owner'),
  code_hash text not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  name text not null check (char_length(name) between 2 and 80),
  kind public.agent_kind not null,
  status public.agent_status not null default 'draft',
  purpose text not null default '' check (char_length(purpose) <= 280),
  environment text not null default 'demo' check (environment in ('demo','dev','prod')),
  capabilities text[] not null default '{}'
    check (capabilities <@ array['observe:read','simulate:run','events:write']),
  owner_user_id uuid references auth.users(id) on delete set null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table public.agent_policies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  agent_id uuid not null,
  version integer not null check (version > 0),
  allowed_actions text[] not null default array['observe','simulate']
    check (allowed_actions <@ array['observe','simulate','request_approval']),
  max_requests_per_minute integer not null default 30 check (max_requests_per_minute between 1 and 600),
  allowed_program_ids text[] not null default '{}' check (cardinality(allowed_program_ids) <= 50),
  max_notional_lamports bigint not null default 0 check (max_notional_lamports between 0 and 9007199254740991),
  owner_approval_threshold_lamports bigint not null default 0
    check (owner_approval_threshold_lamports between 0 and 9007199254740991),
  approval_ttl_seconds integer not null default 900 check (approval_ttl_seconds between 60 and 86400),
  human_approval_required boolean not null default true check (human_approval_required),
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (agent_id, version),
  foreign key (workspace_id, agent_id) references public.agents(workspace_id, id) on delete restrict
);
create unique index one_enabled_policy on public.agent_policies(agent_id) where enabled;

-- Only SHA-256 hashes of 256-bit random tokens are stored.
create table public.external_agent_tokens (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  agent_id uuid not null,
  label text not null check (char_length(label) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (cardinality(scopes) > 0
    and scopes <@ array['observe:read','simulate:run','events:write']),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  window_started_at timestamptz,
  window_count integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, agent_id) references public.agents(workspace_id, id) on delete restrict
);

create table public.agent_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  agent_id uuid not null,
  event_type text not null check (event_type in ('heartbeat','status','observation','error')),
  message text not null default '' check (char_length(message) <= 500),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, agent_id) references public.agents(workspace_id, id) on delete restrict
);

create table public.mev_opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 120),
  source text not null,
  strategy text not null check (strategy in ('arbitrage','backrun','liquidation','fee','liquidity')),
  summary text not null check (char_length(summary) <= 280),
  status text not null default 'open' check (status in ('open','dismissed','expired')),
  observed_at timestamptz not null,
  expires_at timestamptz not null,
  score integer not null check (score between 0 and 100),
  risk text not null check (risk in ('low','medium','high')),
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  value_min_lamports bigint not null,
  value_max_lamports bigint not null,
  features jsonb not null,
  synthetic boolean not null default true,
  created_at timestamptz not null default now(),
  check (value_max_lamports >= value_min_lamports),
  unique (workspace_id, id),
  unique (workspace_id, dedupe_key)
);

create table public.simulations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  agent_id uuid not null,
  opportunity_id uuid,
  policy_version integer not null,
  intent_hash text not null check (intent_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (char_length(action) between 1 and 120),
  cluster text not null check (cluster in ('devnet','testnet','mainnet-beta','localnet')),
  program_ids text[] not null,
  notional_lamports bigint not null check (notional_lamports >= 0),
  adapter text not null check (adapter in ('fixture','rpc')),
  status text not null check (status in ('passed','failed')),
  units_consumed bigint,
  slot bigint,
  error_class text,
  logs_redacted jsonb not null default '[]'::jsonb,
  requested_by uuid, -- no FK: simulations are immutable, and deleting a user must not rewrite them
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 80),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, idempotency_key),
  foreign key (workspace_id, agent_id) references public.agents(workspace_id, id) on delete restrict,
  foreign key (workspace_id, opportunity_id) references public.mev_opportunities(workspace_id, id) on delete restrict
);

create table public.execution_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  simulation_id uuid not null,
  intent_hash text not null,
  policy_version integer not null,
  policy_snapshot jsonb not null,
  requested_action text not null,
  status public.approval_status not null default 'pending',
  requested_by uuid references auth.users(id) on delete set null,
  reviewer_id uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  -- one approval per simulation, ever: approvals are single-use
  unique (workspace_id, simulation_id),
  foreign key (workspace_id, simulation_id) references public.simulations(workspace_id, id) on delete restrict
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces(id) on delete restrict,
  actor_id uuid,
  actor_type text not null check (actor_type in ('user','agent','system')),
  action text not null,
  object_type text not null,
  object_id text,
  outcome text not null default 'success' check (outcome in ('success','denied','failure')),
  correlation_id uuid,
  metadata_redacted jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index on public.workspace_members(user_id);
create index on public.agents(workspace_id, status);
create index on public.external_agent_tokens(workspace_id, agent_id);
create index on public.agent_events(workspace_id, created_at desc);
create index on public.mev_opportunities(workspace_id, observed_at desc);
create index on public.simulations(workspace_id, created_at desc);
create index on public.execution_approvals(workspace_id, status, expires_at);
create index on public.audit_events(workspace_id, id desc);
