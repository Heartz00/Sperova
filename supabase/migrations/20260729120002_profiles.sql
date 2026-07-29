create table public.profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  full_name text,
  headline text,
  location text,
  remote_pref text,
  work_auth text,
  seniority text,
  target_roles text[] not null default '{}',
  salary_min integer,
  currency text,
  skills jsonb not null default '[]',
  experience jsonb not null default '[]',
  education jsonb not null default '[]',
  embedding vector(384),
  profile_version integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = user_id);

create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = user_id);

create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = user_id);

-- ivfflat needs data to cluster well; fine to create empty now, REINDEX once
-- there's a meaningful number of profiles.
create index profiles_embedding_idx on public.profiles
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);
