-- Canonical skills taxonomy (seeded later from ESCO/O*NET) and the free learning
-- resources mapped to each skill. Reference data: any authenticated user can read,
-- only the service role (which bypasses RLS) can write.

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  canonical_name text not null unique,
  aliases text[] not null default '{}',
  category text
);

alter table public.skills enable row level security;

create policy "skills_select_authenticated" on public.skills
  for select to authenticated using (true);

create table public.learning_resources (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  title text not null,
  provider text,
  url text not null,
  is_free boolean not null default true,
  level text,
  minutes integer
);

alter table public.learning_resources enable row level security;

create policy "learning_resources_select_authenticated" on public.learning_resources
  for select to authenticated using (true);

create index learning_resources_skill_id_idx on public.learning_resources (skill_id);
