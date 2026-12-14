-- Deadlines, a fuller application tracker, and a market snapshot -- the
-- "daily report" deliverables of the remote job search brief (see
-- docs/DECISIONS.md, 2026-12-13).

-- The source's own closing date, where it publishes one (Himalayas, Jobicy).
-- The expire stage retires jobs past it.
alter table public.jobs add column expires_at timestamptz;

-- Tracker fields the brief asks for beyond status + submission date.
alter table public.applications
  add column deadline date,
  add column follow_up_on date;

-- One-call summary for the Market screen, scoped to the caller's country
-- (via their profile -- SECURITY INVOKER, so RLS on profiles applies and a
-- caller can only ever summarise for themselves). Covers live remote jobs
-- in the three target families, posted in the last p_days.
--
-- "confirmed" = the posting (or its source) says it hires in the caller's
-- country or worldwide; "unconfirmed" = it doesn't say. Restricted-elsewhere
-- jobs are excluded entirely, same as match_jobs_for_user.
create or replace function public.market_snapshot(p_days integer default 14)
returns jsonb
language plpgsql
stable
as $$
declare
  v_code text;
  v_result jsonb;
begin
  select p.country_code into v_code from public.profiles p where p.user_id = auth.uid();

  with pool as (
    select j.id, j.title, j.category, j.description, j.salary_min, j.salary_max, j.salary_currency,
           j.posted_at, j.expires_at, c.name as company,
           (j.remote_scope = 'worldwide' or (v_code is not null and v_code = any(j.remote_countries))) as confirmed
    from public.jobs j
    left join public.companies c on c.id = j.company_id
    where j.status = 'live'
      and j.is_remote
      and j.category is not null
      and coalesce(j.trust_score, 0) >= 40
      and coalesce(j.posted_at, j.last_seen_at) >= now() - make_interval(days => p_days)
      and (
        v_code is null
        or j.remote_scope is null
        or j.remote_scope in ('worldwide', 'unknown')
        or v_code = any(j.remote_countries)
      )
  ),
  confirmed as (select * from pool where confirmed)
  select jsonb_build_object(
    'country_code', v_code,
    'days', p_days,
    'confirmed_total', (select count(*) from confirmed),
    'unconfirmed_total', (select count(*) from pool where not confirmed),
    'new_last_24h', (select count(*) from confirmed where posted_at >= now() - interval '24 hours'),
    'closing_within_7d', (select count(*) from confirmed where expires_at between now() and now() + interval '7 days'),
    'by_category', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from confirmed group by category) x), '{}'::jsonb),
    'top_companies', coalesce((
      select jsonb_agg(jsonb_build_object('name', company, 'jobs', n) order by n desc, company)
      from (select company, count(*) n from confirmed where company is not null group by company order by n desc, company limit 10) x
    ), '[]'::jsonb),
    'top_paid', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'company', company, 'salary_min', salary_min,
                                          'salary_max', salary_max, 'currency', salary_currency) order by salary_max desc)
      from (
        select * from confirmed
        where salary_max is not null and salary_currency in ('USD', 'GBP', 'EUR')
        order by salary_max desc
        limit 10
      ) x
    ), '[]'::jsonb),
    'top_skills', coalesce((
      select jsonb_agg(jsonb_build_object('name', canonical_name, 'jobs', n) order by n desc)
      from (
        select s.canonical_name, count(*) n
        from public.skills s
        join confirmed j on exists (
          select 1 from unnest(array[s.canonical_name] || s.aliases) as name
          where j.description ~ (
            -- whole-token match; case-sensitive for short names so "Go" or
            -- "R" don't match ordinary words
            case when length(name) <= 3 then '' else '(?i)' end
            || '(^|[^A-Za-z0-9])' || regexp_replace(name, '([.+*?^$()\[\]{}|\\])', '\\\1', 'g') || '($|[^A-Za-z0-9])'
          )
        )
        group by s.canonical_name
        order by n desc
        limit 12
      ) x
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

grant execute on function public.market_snapshot(integer) to authenticated;
