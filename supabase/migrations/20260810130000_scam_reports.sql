-- Scam Checker "report" button (design spec section C.7): feeds a labeled
-- dataset of user-flagged messages for future classifier tuning. Insert-only
-- and anonymous by design -- the Scam Checker itself works without an
-- account, so this can't require one either. No select policy for anon/
-- authenticated: nobody can read back other users' submissions from the
-- client, only via the dashboard/service role.
create table public.scam_reports (
  id uuid primary key default gen_random_uuid(),
  submitted_text text not null,
  shown_verdict text not null check (shown_verdict in ('likely_scam', 'caution', 'looks_legitimate')),
  shown_reasons jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.scam_reports enable row level security;

create policy "scam_reports_insert_anyone" on public.scam_reports
  for insert to anon, authenticated with check (true);
