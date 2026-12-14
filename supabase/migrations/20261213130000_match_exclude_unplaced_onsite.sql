-- match_jobs_for_user: stop surfacing on-site jobs whose country can't be
-- identified ("Hybrid", "In-Office", "NY office", "N/A" -- 794 live jobs on
-- 2026-12-13). The previous version let them through, and for a Nigeria
-- profile they made up 40 of the top 60 matches: office jobs the user almost
-- certainly can't attend, which the remote job search brief excludes
-- ("positions requiring physical relocation, mandatory office attendance").
-- Otherwise identical to 20261211120000_remote_eligibility.sql.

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
    -- eligibility: drop remote jobs restricted to other countries, on-site
    -- jobs abroad, and on-site jobs whose country can't be identified
    and (
      v_country_code is null
      or j.remote_scope is null
      or j.remote_scope in ('worldwide', 'unknown')
      or v_country_code = any(j.remote_countries)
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
