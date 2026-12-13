-- Run once in the Supabase SQL Editor.
-- Follow-up messages after 🟡 early alerts, and the best multiple each
-- alert reached (used by the Winners page).
alter table public.early_alerts add column if not exists peak_multiple numeric;
alter table public.early_alerts add column if not exists peak_at timestamptz;
alter table public.early_alerts add column if not exists last_milestone integer not null default 0;
alter table public.early_alerts add column if not exists dump_warned boolean not null default false;
