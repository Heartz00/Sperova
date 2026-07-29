create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  version_name text not null,
  storage_path text not null,
  mime text not null,
  parsed_json jsonb,
  quality_score integer,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.resumes enable row level security;

create policy "resumes_select_own" on public.resumes
  for select using (auth.uid() = user_id);

create policy "resumes_insert_own" on public.resumes
  for insert with check (auth.uid() = user_id);

create policy "resumes_update_own" on public.resumes
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "resumes_delete_own" on public.resumes
  for delete using (auth.uid() = user_id);

create index resumes_user_id_idx on public.resumes (user_id);

-- resume_reviews has no user_id column of its own; ownership is derived through
-- the parent resume, so every policy joins back to resumes.

create table public.resume_reviews (
  id uuid primary key default gen_random_uuid(),
  resume_id uuid not null references public.resumes (id) on delete cascade,
  suggestions jsonb not null default '[]',
  accepted jsonb not null default '[]',
  created_at timestamptz not null default now()
);

alter table public.resume_reviews enable row level security;

create policy "resume_reviews_select_own" on public.resume_reviews
  for select using (
    exists (select 1 from public.resumes r where r.id = resume_id and r.user_id = auth.uid())
  );

create policy "resume_reviews_insert_own" on public.resume_reviews
  for insert with check (
    exists (select 1 from public.resumes r where r.id = resume_id and r.user_id = auth.uid())
  );

create policy "resume_reviews_update_own" on public.resume_reviews
  for update using (
    exists (select 1 from public.resumes r where r.id = resume_id and r.user_id = auth.uid())
  ) with check (
    exists (select 1 from public.resumes r where r.id = resume_id and r.user_id = auth.uid())
  );

create policy "resume_reviews_delete_own" on public.resume_reviews
  for delete using (
    exists (select 1 from public.resumes r where r.id = resume_id and r.user_id = auth.uid())
  );

create index resume_reviews_resume_id_idx on public.resume_reviews (resume_id);
