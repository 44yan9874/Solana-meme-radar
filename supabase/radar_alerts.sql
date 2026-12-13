-- Run once in the Supabase SQL Editor.
-- Remembers which coins have already been alerted on Telegram.
create table if not exists public.radar_alerts (
  token_address text primary key,
  symbol text,
  score integer,
  alerted_at timestamptz not null default now()
);

alter table public.radar_alerts enable row level security;

grant select, insert, update, delete on table public.radar_alerts to service_role;
