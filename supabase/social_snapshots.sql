-- Run once in the Supabase SQL Editor.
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

create index if not exists social_snapshots_token_time_idx
  on public.social_snapshots (token_address, recorded_at desc);

alter table public.social_snapshots enable row level security;

grant select, insert, update, delete on table public.social_snapshots to service_role;
