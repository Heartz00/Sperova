create table public.interview_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  questions jsonb not null default '[]',
  answers jsonb not null default '[]',
  feedback jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.interview_sessions enable row level security;

create policy "interview_sessions_select_own" on public.interview_sessions
  for select using (auth.uid() = user_id);

create policy "interview_sessions_insert_own" on public.interview_sessions
  for insert with check (auth.uid() = user_id);

create policy "interview_sessions_update_own" on public.interview_sessions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "interview_sessions_delete_own" on public.interview_sessions
  for delete using (auth.uid() = user_id);

-- notifications_log is written only by service-role Edge Functions (push/WhatsApp
-- dispatch), so there is deliberately no insert/update/delete policy for clients --
-- users can only ever read their own log.

create table public.notifications_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  sent_at timestamptz not null default now()
);

alter table public.notifications_log enable row level security;

create policy "notifications_log_select_own" on public.notifications_log
  for select using (auth.uid() = user_id);

-- scam_checks: schema matches spec section 3 as written (user_id not null). The
-- spec's Phase 3 vision of an account-free scam checker will need a follow-up
-- migration (nullable user_id + a scoped anon-insert policy) -- deferred, see
-- docs/DECISIONS.md.

create table public.scam_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  input_text text not null,
  verdict text,
  risk_score integer check (risk_score between 0 and 100),
  reasons jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.scam_checks enable row level security;

create policy "scam_checks_select_own" on public.scam_checks
  for select using (auth.uid() = user_id);

create policy "scam_checks_insert_own" on public.scam_checks
  for insert with check (auth.uid() = user_id);

create policy "scam_checks_delete_own" on public.scam_checks
  for delete using (auth.uid() = user_id);
