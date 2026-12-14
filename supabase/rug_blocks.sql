-- Coins the rug check stopped from being alerted, and why.
-- Used to tune the limits in src/lib/rugCheck.ts.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.rug_blocks (
  token_address text not null,
  alert_kind text not null,          -- 'early' or 'radar'
  symbol text,
  reasons text[] not null default '{}',
  facts jsonb,                       -- what the check saw (holders, top 10 %, dev, ...)
  blocked_at timestamptz not null default now(),
  primary key (token_address, alert_kind)
);

create index if not exists rug_blocks_blocked_at_idx
  on public.rug_blocks (blocked_at desc);

-- Only the background jobs (service role key) use this table.
alter table public.rug_blocks enable row level security;
