-- Run once in the Supabase SQL Editor (safe to run again).
-- Saved X and Telegram checks, one row per check (kept for growth tracking).
create table if not exists public.social_snapshots (
  id bigint generated always as identity primary key,
  token_address text not null,
  twitter_username text,
  telegram_url text,
  twitter_followers integer,
  twitter_engagement numeric,
  mentions_24h integer,
  twitter_created_at timestamptz,
  telegram_members integer,
  recorded_at timestamptz not null default now()
);

-- 'profile' (cheap) or 'full' (engagement + mentions); cost of the X check.
alter table public.social_snapshots add column if not exists tier text;
alter table public.social_snapshots add column if not exists cost_usd numeric not null default 0;

create index if not exists social_snapshots_token_time_idx
  on public.social_snapshots (token_address, recorded_at desc);
create index if not exists social_snapshots_time_idx
  on public.social_snapshots (recorded_at);

alter table public.social_snapshots enable row level security;

grant select, insert, update, delete on table public.social_snapshots to service_role;
