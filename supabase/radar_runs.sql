-- Run once in the Supabase SQL Editor.
-- One row per background radar run (every ~5 min), for the dashboard's
-- mini charts. Rows older than 7 days are removed by the alert job.
create table if not exists public.radar_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  checked integer not null,
  passed integer not null,
  high_count integer not null,
  top_score integer
);

create index if not exists radar_runs_ran_at_idx on public.radar_runs (ran_at desc);

alter table public.radar_runs enable row level security;

grant select, insert, update, delete on table public.radar_runs to service_role;
