create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text,
  ats_type text,
  verified boolean not null default false,
  first_seen timestamptz not null default now(),
  notes text
);

alter table public.companies enable row level security;

create policy "companies_select_authenticated" on public.companies
  for select to authenticated using (true);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_job_id text not null,
  company_id uuid references public.companies (id) on delete set null,
  title text not null,
  description text not null,
  description_hash text not null,
  location text,
  country text,
  is_remote boolean not null default false,
  salary_min integer,
  salary_max integer,
  salary_currency text,
  employment_type text,
  seniority text,
  apply_url text not null,
  posted_at timestamptz,
  last_seen_at timestamptz not null default now(),
  status text not null default 'live' check (status in ('live', 'expired')),
  trust_score integer check (trust_score between 0 and 100),
  trust_reasons jsonb not null default '[]',
  embedding vector(384),
  unique (source, source_job_id)
);

alter table public.jobs enable row level security;

create policy "jobs_select_authenticated" on public.jobs
  for select to authenticated using (true);

create index jobs_status_country_posted_idx on public.jobs (status, country, posted_at desc);
create index jobs_description_hash_idx on public.jobs (description_hash);
create index jobs_embedding_idx on public.jobs
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);

create table public.job_skills (
  job_id uuid not null references public.jobs (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  is_required boolean not null default true,
  primary key (job_id, skill_id)
);

alter table public.job_skills enable row level security;

create policy "job_skills_select_authenticated" on public.job_skills
  for select to authenticated using (true);

create index job_skills_skill_id_idx on public.job_skills (skill_id);
