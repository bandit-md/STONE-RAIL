export interface Env {
  ENVIRONMENT: "demo" | "dev" | "prod";
  ALLOWED_ORIGINS: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  /** secret */ SUPABASE_SERVICE_ROLE_KEY: string;
  /** secret; leave unset to disable ingestion */ INGEST_SECRET?: string;
  SIMULATION_ADAPTER?: "fixture" | "rpc";
  /** secret; server only */ SOLANA_RPC_URL?: string;
  SOLANA_CLUSTER?: string;
}
