-- Profiles never got an explicit country column in the original schema
-- (spec section 3) -- needed now for the "country/remote" hard filter
-- (spec section 4.3, stage 1).
alter table public.profiles add column country text;

-- Matching engine stage 1 (spec section 4.3): pgvector cosine-similarity
-- retrieval, filtered by hard constraints, returns the top p_limit
-- candidates. Stage 2 (LLM re-rank into a top 10-15 with match_score/
-- why_text/matched_skills/gap_skills) is a separate concern layered on top
-- of this.
--
-- Real-world data completeness note: several "hard" constraints from the
-- spec are implemented permissively where the underlying data is commonly
-- absent across our multi-source catalog (e.g. most jobs don't disclose a
-- salary), rather than a strict filter silently gutting results to
-- near-zero. Each permissive fallback is called out inline below.
-- work_auth has no equivalent structured signal on the jobs side yet (no
-- adapter currently extracts sponsorship/citizenship requirements) and is
-- not filtered on at all -- deferred, see spec section 7's visa-sponsorship
-- filter as the eventual home for that signal.
--
-- SECURITY INVOKER (the default for a plain SQL function): profiles RLS
-- still applies to the `p` reference, so even if a caller passes another
-- user's p_user_id, the cross join sees zero profile rows for anyone but
-- the caller's own profile. p_user_id is kept explicit per the spec's
-- literal signature rather than implied from auth.uid() internally.
create or replace function public.match_jobs_for_user(
  p_user_id uuid,
  p_limit integer default 50
)
returns table (
  job_id uuid,
  similarity double precision
)
language sql
stable
as $$
  select j.id as job_id,
         1 - (j.embedding <=> p.embedding) as similarity
  from public.jobs j
  cross join public.profiles p
  where p.user_id = p_user_id
    and p.embedding is not null
    and j.embedding is not null
    and j.status = 'live'
    and j.trust_score >= 40
    -- country/remote: permissive when either side has no country signal
    and (
      j.is_remote
      or p.country is null
      or j.country is null
      or j.country ilike '%' || p.country || '%'
      or p.country ilike '%' || j.country || '%'
    )
    -- salary floor: permissive when the job doesn't disclose salary, or
    -- currencies don't match (no conversion implemented)
    and (
      p.salary_min is null
      or j.salary_max is null
      or j.salary_currency is null
      or p.currency is null
      or j.salary_currency <> p.currency
      or j.salary_max >= p.salary_min
    )
    -- seniority band: permissive when either side lacks a signal
    and (
      p.seniority is null
      or j.seniority is null
      or j.seniority = p.seniority
    )
  order by j.embedding <=> p.embedding
  limit p_limit;
$$;

-- anon excluded deliberately: matching requires an authenticated profile.
grant execute on function public.match_jobs_for_user(uuid, integer) to authenticated;
