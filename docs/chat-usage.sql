-- Goliathon step 1c: count chat questions per case per day (for the shared
-- allowance limit) without storing any words. Safe to run at any time.
create table if not exists public.chat_usage (
  case_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_usage_case_time on public.chat_usage (case_id, created_at);
alter table public.chat_usage enable row level security;
revoke all on table public.chat_usage from anon, authenticated;
