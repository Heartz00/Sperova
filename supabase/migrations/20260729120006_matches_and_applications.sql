create table public.matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  match_score integer check (match_score between 0 and 100),
  readiness_score integer check (readiness_score between 0 and 100),
  why_text text,
  matched_skills jsonb not null default '[]',
  gap_skills jsonb not null default '[]',
  surfaced_at timestamptz not null default now(),
  seen_at timestamptz,
  unique (user_id, job_id)
);

alter table public.matches enable row level security;

create policy "matches_select_own" on public.matches
  for select using (auth.uid() = user_id);

create policy "matches_insert_own" on public.matches
  for insert with check (auth.uid() = user_id);

create policy "matches_update_own" on public.matches
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "matches_delete_own" on public.matches
  for delete using (auth.uid() = user_id);

create index matches_user_id_surfaced_idx on public.matches (user_id, surfaced_at desc);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  resume_id uuid references public.resumes (id) on delete set null,
  status text not null default 'saved'
    check (status in ('saved', 'applied', 'responded', 'interview', 'offer', 'rejected')),
  applied_at timestamptz,
  last_update_at timestamptz not null default now(),
  notes text
);

alter table public.applications enable row level security;

create policy "applications_select_own" on public.applications
  for select using (auth.uid() = user_id);

create policy "applications_insert_own" on public.applications
  for insert with check (auth.uid() = user_id);

create policy "applications_update_own" on public.applications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "applications_delete_own" on public.applications
  for delete using (auth.uid() = user_id);

create index applications_user_id_idx on public.applications (user_id);
