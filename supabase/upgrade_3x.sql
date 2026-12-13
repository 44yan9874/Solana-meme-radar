-- Run once in the Supabase SQL Editor (safe to run again).
-- 3x tracking, signal snapshots, launch checks and the smart-money list.

-- When each tracked coin first reached 2x / 3x / 5x, and everything we
-- knew about it when it was spotted.
alter table public.radar_results add column if not exists features jsonb;
alter table public.radar_results add column if not exists hit_2x_at timestamptz;
alter table public.radar_results add column if not exists hit_3x_at timestamptz;
alter table public.radar_results add column if not exists hit_5x_at timestamptz;

alter table public.early_alerts add column if not exists hit_2x_at timestamptz;
alter table public.early_alerts add column if not exists hit_3x_at timestamptz;
alter table public.early_alerts add column if not exists hit_5x_at timestamptz;

-- Launch analysis per coin (bundles, snipers, early buyers). Saved once.
create table if not exists public.coin_checks (
  mint text primary key,
  launch jsonb,
  updated_at timestamptz not null default now()
);
alter table public.coin_checks enable row level security;
grant select, insert, update, delete on table public.coin_checks to service_role;

-- Early buyers of coins that went 3x. Wallets that keep showing up early
-- in winners become the "smart money" signal later.
create table if not exists public.smart_wallets (
  wallet text primary key,
  wins integer not null default 0,
  coins text[] not null default '{}',
  first_win_at timestamptz,
  last_win_at timestamptz
);
alter table public.smart_wallets enable row level security;
grant select, insert, update, delete on table public.smart_wallets to service_role;
