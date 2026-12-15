-- Apply this migration in Supabase SQL Editor before enabling Supabase storage.
create table if not exists public.coding_tasks (
 id uuid primary key, prompt text not null,
 status text not null check(status in ('queued','planning','running','paused','completed','failed','cancelled')),
 created_at timestamptz not null, updated_at timestamptz not null,
 attempts integer not null default 0 check(attempts>=0),
 plan jsonb, checkpoint jsonb, summary text, last_error text, retry_at timestamptz
);
create index if not exists coding_tasks_updated_at_idx on public.coding_tasks(updated_at desc);
create index if not exists coding_tasks_due_retry_idx on public.coding_tasks(retry_at) where status='paused';
alter table public.coding_tasks enable row level security;
-- No anon/authenticated policies: only the server-side secret key may access task records.
