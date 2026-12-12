-- Run once in the Supabase SQL Editor.
-- Stores brand-new Pump.fun coins and when they graduate.
create table if not exists public.launches (
  mint text primary key,
  name text,
  symbol text,
  creator text,
  uri text,
  signature text,
  pool text,
  initial_buy_sol numeric,
  market_cap_sol numeric,
  status text not null default 'NEW',   -- NEW or GRADUATED
  created_at timestamptz default now(),
  graduated_at timestamptz
);

create index if not exists launches_status_created_idx
  on public.launches (status, created_at desc);
create index if not exists launches_status_graduated_idx
  on public.launches (status, graduated_at desc);

-- Only the server (service role key) can read or write this table.
alter table public.launches enable row level security;

-- New tables made with SQL don't give the server access automatically.
grant select, insert, update, delete on table public.launches to service_role;
