-- Run once in the Supabase SQL Editor.
-- 🟡 Early alerts (coins in their first 30 minutes), tracked 1h/6h/24h later
-- the same way as radar_results.
create table if not exists public.early_alerts (
  token_address text primary key,
  symbol text,
  name text,
  pair_address text,
  first_seen_at timestamptz not null default now(),
  first_score integer,
  age_minutes integer,
  buys_5m integer,
  sells_5m integer,
  volume_5m numeric,
  price_at_first numeric,
  market_cap_at_first numeric,
  liquidity_at_first numeric,
  change_1h numeric,
  change_6h numeric,
  change_24h numeric,
  peak_pct numeric,
  low_pct numeric,
  liquidity_now numeric,
  rugged boolean not null default false,
  checked_1h_at timestamptz,
  checked_6h_at timestamptz,
  checked_24h_at timestamptz
);

create index if not exists early_alerts_first_seen_idx
  on public.early_alerts (first_seen_at desc);

alter table public.early_alerts enable row level security;

grant select, insert, update, delete on table public.early_alerts to service_role;
