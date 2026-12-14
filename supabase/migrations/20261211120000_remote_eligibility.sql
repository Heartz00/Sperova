-- Remote-hiring eligibility + job category.
--
-- "Remote" doesn't mean "open to you": a dry run over the live catalog
-- (2026-12-11) found only 93 of 5,776 live remote jobs actually hire in
-- Nigeria -- most are US/Canada-only. The ingestion classify stage
-- (services/ingestion/src/stages/classify.ts, logic in
-- packages/shared/src/lib/eligibility.ts) now records where each job can
-- hire; this migration stores it and makes match_jobs_for_user drop jobs
-- the user can't take. See docs/DECISIONS.md.

alter table public.jobs
  add column category text check (category in ('ai_ml', 'data', 'software')),
  add column remote_scope text check (remote_scope in ('onsite', 'worldwide', 'restricted', 'unknown')),
  add column remote_countries text[] not null default '{}',
  add column eligibility_evidence text;

create index jobs_status_category_idx on public.jobs (status, category);

-- Country dictionary, seeded from packages/shared/src/lib/geo.ts (COUNTRIES).
-- Keep the two in sync. Used to resolve a profile's free-text country.
create table public.countries (
  code text primary key,
  name text not null,
  aliases text[] not null default '{}',
  region text not null
);

alter table public.countries enable row level security;

create policy "countries_select_all" on public.countries
  for select using (true);

insert into public.countries (code, name, aliases, region) values
('NG', 'Nigeria', array['nga', 'naija']::text[], 'africa'),
  ('GH', 'Ghana', array[]::text[], 'africa'),
  ('KE', 'Kenya', array[]::text[], 'africa'),
  ('ZA', 'South Africa', array['rsa']::text[], 'africa'),
  ('EG', 'Egypt', array[]::text[], 'africa'),
  ('MA', 'Morocco', array[]::text[], 'africa'),
  ('TN', 'Tunisia', array[]::text[], 'africa'),
  ('RW', 'Rwanda', array[]::text[], 'africa'),
  ('UG', 'Uganda', array[]::text[], 'africa'),
  ('TZ', 'Tanzania', array[]::text[], 'africa'),
  ('ET', 'Ethiopia', array[]::text[], 'africa'),
  ('SN', 'Senegal', array[]::text[], 'africa'),
  ('CI', 'Cote d''Ivoire', array['côte d''ivoire', 'ivory coast']::text[], 'africa'),
  ('CM', 'Cameroon', array[]::text[], 'africa'),
  ('ZM', 'Zambia', array[]::text[], 'africa'),
  ('ZW', 'Zimbabwe', array[]::text[], 'africa'),
  ('MU', 'Mauritius', array[]::text[], 'africa'),
  ('GB', 'United Kingdom', array['uk', 'u.k.', 'great britain', 'britain', 'england', 'scotland', 'wales']::text[], 'europe'),
  ('IE', 'Ireland', array[]::text[], 'europe'),
  ('DE', 'Germany', array['deutschland']::text[], 'europe'),
  ('FR', 'France', array[]::text[], 'europe'),
  ('NL', 'Netherlands', array['the netherlands', 'holland']::text[], 'europe'),
  ('BE', 'Belgium', array[]::text[], 'europe'),
  ('LU', 'Luxembourg', array[]::text[], 'europe'),
  ('ES', 'Spain', array[]::text[], 'europe'),
  ('PT', 'Portugal', array[]::text[], 'europe'),
  ('IT', 'Italy', array[]::text[], 'europe'),
  ('CH', 'Switzerland', array[]::text[], 'europe'),
  ('AT', 'Austria', array[]::text[], 'europe'),
  ('SE', 'Sweden', array[]::text[], 'europe'),
  ('NO', 'Norway', array[]::text[], 'europe'),
  ('DK', 'Denmark', array[]::text[], 'europe'),
  ('FI', 'Finland', array[]::text[], 'europe'),
  ('PL', 'Poland', array[]::text[], 'europe'),
  ('CZ', 'Czech Republic', array['czechia']::text[], 'europe'),
  ('RO', 'Romania', array[]::text[], 'europe'),
  ('HU', 'Hungary', array[]::text[], 'europe'),
  ('GR', 'Greece', array[]::text[], 'europe'),
  ('BG', 'Bulgaria', array[]::text[], 'europe'),
  ('HR', 'Croatia', array[]::text[], 'europe'),
  ('RS', 'Serbia', array[]::text[], 'europe'),
  ('UA', 'Ukraine', array[]::text[], 'europe'),
  ('EE', 'Estonia', array[]::text[], 'europe'),
  ('LT', 'Lithuania', array[]::text[], 'europe'),
  ('LV', 'Latvia', array[]::text[], 'europe'),
  ('TR', 'Turkey', array['türkiye', 'turkiye']::text[], 'europe'),
  ('AE', 'United Arab Emirates', array['uae', 'dubai']::text[], 'middle_east'),
  ('SA', 'Saudi Arabia', array['ksa']::text[], 'middle_east'),
  ('IL', 'Israel', array[]::text[], 'middle_east'),
  ('QA', 'Qatar', array[]::text[], 'middle_east'),
  ('US', 'United States', array['usa', 'us', 'u.s.', 'u.s.a.', 'united states of america']::text[], 'north_america'),
  ('CA', 'Canada', array[]::text[], 'north_america'),
  ('MX', 'Mexico', array['méxico']::text[], 'latam'),
  ('BR', 'Brazil', array['brasil']::text[], 'latam'),
  ('AR', 'Argentina', array[]::text[], 'latam'),
  ('CO', 'Colombia', array[]::text[], 'latam'),
  ('CL', 'Chile', array[]::text[], 'latam'),
  ('PE', 'Peru', array[]::text[], 'latam'),
  ('UY', 'Uruguay', array[]::text[], 'latam'),
  ('CR', 'Costa Rica', array[]::text[], 'latam'),
  ('IN', 'India', array['ind', 'bharat']::text[], 'asia'),
  ('PK', 'Pakistan', array[]::text[], 'asia'),
  ('BD', 'Bangladesh', array[]::text[], 'asia'),
  ('LK', 'Sri Lanka', array[]::text[], 'asia'),
  ('PH', 'Philippines', array[]::text[], 'asia'),
  ('ID', 'Indonesia', array[]::text[], 'asia'),
  ('MY', 'Malaysia', array[]::text[], 'asia'),
  ('SG', 'Singapore', array[]::text[], 'asia'),
  ('TH', 'Thailand', array[]::text[], 'asia'),
  ('VN', 'Vietnam', array['viet nam']::text[], 'asia'),
  ('JP', 'Japan', array[]::text[], 'asia'),
  ('KR', 'South Korea', array['korea']::text[], 'asia'),
  ('CN', 'China', array[]::text[], 'asia'),
  ('HK', 'Hong Kong', array[]::text[], 'asia'),
  ('TW', 'Taiwan', array[]::text[], 'asia'),
  ('AU', 'Australia', array[]::text[], 'oceania'),
  ('NZ', 'New Zealand', array[]::text[], 'oceania');

-- "Nigeria", "nigeria", "NG", "Lagos, Nigeria" -> 'NG'; anything else -> null.
create or replace function public.resolve_country_code(p_text text)
returns text
language sql
stable
as $$
  select c.code
  from public.countries c, lateral (select lower(btrim(p_text)) as t) x
  where x.t <> ''
    and (
      x.t = lower(c.code)
      or x.t = lower(c.name)
      or x.t = any(c.aliases)
      or x.t ~ ('(^|[^a-z])' || lower(c.name) || '($|[^a-z])')
    )
  order by (x.t = lower(c.code) or x.t = lower(c.name) or x.t = any(c.aliases)) desc
  limit 1;
$$;

alter table public.profiles add column country_code text;

create or replace function public.profiles_set_country_code()
returns trigger
language plpgsql
as $$
begin
  new.country_code := public.resolve_country_code(new.country);
  return new;
end;
$$;

create trigger profiles_set_country_code
  before insert or update of country on public.profiles
  for each row execute function public.profiles_set_country_code();

update public.profiles set country_code = public.resolve_country_code(country);

-- Same as 20260810120000_match_jobs_for_user_use_index.sql, plus the
-- eligibility filter. Jobs not yet classified (remote_scope is null) and
-- ones whose posting doesn't say where it hires ('unknown') stay in -- the
-- app labels those "eligibility unconfirmed" rather than hiding them.
create or replace function public.match_jobs_for_user(
  p_user_id uuid,
  p_limit integer default 50
)
returns table (
  job_id uuid,
  similarity double precision
)
language plpgsql
stable
as $$
declare
  v_embedding vector(384);
  v_country text;
  v_country_code text;
  v_salary_min numeric;
  v_currency text;
  v_seniority text;
begin
  select p.embedding, p.country, p.country_code, p.salary_min, p.currency, p.seniority
    into v_embedding, v_country, v_country_code, v_salary_min, v_currency, v_seniority
  from public.profiles p
  where p.user_id = p_user_id;

  if v_embedding is null then
    return;
  end if;

  return query
  select j.id as job_id,
         1 - (j.embedding <=> v_embedding) as similarity
  from public.jobs j
  where j.embedding is not null
    and j.status = 'live'
    and j.trust_score >= 40
    -- country/remote: permissive when either side has no country signal
    and (
      j.is_remote
      or v_country is null
      or j.country is null
      or j.country ilike '%' || v_country || '%'
      or v_country ilike '%' || j.country || '%'
    )
    -- eligibility: drop remote jobs restricted to other countries and
    -- on-site jobs abroad
    and (
      v_country_code is null
      or j.remote_scope is null
      or j.remote_scope in ('worldwide', 'unknown')
      or v_country_code = any(j.remote_countries)
      or (j.remote_scope = 'onsite' and cardinality(j.remote_countries) = 0)
    )
    -- salary floor: permissive when the job doesn't disclose salary, or
    -- currencies don't match (no conversion implemented)
    and (
      v_salary_min is null
      or j.salary_max is null
      or j.salary_currency is null
      or v_currency is null
      or j.salary_currency <> v_currency
      or j.salary_max >= v_salary_min
    )
    -- seniority band: permissive when either side lacks a signal
    and (
      v_seniority is null
      or j.seniority is null
      or j.seniority = v_seniority
    )
  order by j.embedding <=> v_embedding
  limit p_limit;
end;
$$;

grant execute on function public.match_jobs_for_user(uuid, integer) to authenticated;
