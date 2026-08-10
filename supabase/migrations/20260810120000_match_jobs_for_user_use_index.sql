-- match_jobs_for_user was timing out in production (statement timeout) once
-- the jobs table reached ~14k rows. Root cause: `order by j.embedding <=>
-- p.embedding` referenced p.embedding via the cross join, not a bound
-- literal, so Postgres could not use jobs_embedding_idx (ivfflat) for the
-- ORDER BY -- pgvector's ANN operator classes only kick in when the
-- comparison vector is a plan-time parameter/constant. That forced a full
-- sequential scan + distance computation over every live job on every call.
--
-- Fix: resolve the caller's profile embedding into a variable first, then
-- use that variable (now a bound parameter within the query) as the
-- comparison vector. Same SECURITY INVOKER semantics as before -- the
-- initial select against profiles still goes through RLS, so a caller
-- passing another user's p_user_id still only ever resolves their own
-- profile (or none).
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
  v_salary_min numeric;
  v_currency text;
  v_seniority text;
begin
  select p.embedding, p.country, p.salary_min, p.currency, p.seniority
    into v_embedding, v_country, v_salary_min, v_currency, v_seniority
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
