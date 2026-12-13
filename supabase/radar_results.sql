-- Run once in the Supabase SQL Editor.
-- Results tracker: every coin the background radar scores is recorded the
-- first time it's seen, then checked 1h, 6h and 24h later.
create table if not exists public.radar_results (
  token_address text primary key,
  symbol text,
  name text,
  pair_address text,
  first_seen_at timestamptz not null default now(),
  first_score integer,
  max_score integer,
  alerted boolean not null default false,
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

create index if not exists radar_results_first_seen_idx
  on public.radar_results (first_seen_at desc);

alter table public.radar_results enable row level security;

grant select, insert, update, delete on table public.radar_results to service_role;
