-- Daily digest: a morning summary of new matches open to the user, plus
-- tracker reminders, sent as a push notification at 8am local time
-- (08:00 WAT for Nigeria -- the remote job search brief's "daily digest").
--
-- A digest is computed once per user per local day by the hourly
-- services/ingestion digest job (service role) and stored in
-- daily_digests, which is also what the app's Digest screen reads -- so the
-- web build (no push tokens) and users who declined notifications still get
-- the same digest in-app.

-- ---------------------------------------------------------------------------
-- When a job first appeared in Sperova. "New since your last digest" can't use
-- posted_at (often missing, and boards like Himalayas list jobs days after
-- posting) or last_seen_at (bumped every ingestion run). The upsert stage
-- never sends this column, so re-ingesting a job leaves it untouched.
--
-- Deliberately NOT backfilled: rewriting all ~85k jobs rows (embeddings and
-- all) filled the database disk during a rehearsal of this migration on
-- 2026-12-14 and put the project into read-only mode. Adding a nullable
-- column and then a default only touches the catalog, so existing rows stay
-- null and build_digest falls back to posted_at for them.
alter table public.jobs add column first_seen_at timestamptz;
alter table public.jobs alter column first_seen_at set default now();

-- ---------------------------------------------------------------------------
-- Digest preferences live on public.users (account-level), editable by the
-- user through the existing users_update_own policy.
alter table public.users
  add column digest_enabled boolean not null default true,
  add column digest_hour smallint not null default 8 check (digest_hour between 0 and 23),
  add column timezone text not null default 'Africa/Lagos';

-- ---------------------------------------------------------------------------
-- Expo push tokens, one row per device. A device that signs into a different
-- account moves to that account, which RLS can't express as a client upsert
-- (the old row is invisible to the new user), so writes go through
-- register_push_token / unregister_push_token below. Clients may only read
-- their own rows.
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

create policy "push_tokens_select_own" on public.push_tokens
  for select using (auth.uid() = user_id);

create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if p_token !~ '^Expo(nent)?PushToken\[.+\]$' then
    raise exception 'not an Expo push token';
  end if;
  insert into public.push_tokens (token, user_id, platform)
  values (p_token, auth.uid(), p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        last_seen_at = now();
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;

-- ---------------------------------------------------------------------------
-- One digest per user per local day. Written only by the service-role digest
-- job; the unique key makes a re-run of the hourly job a no-op.
create table public.daily_digests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  digest_date date not null,
  since timestamptz not null,
  summary jsonb not null,
  push_status text not null
    check (push_status in ('pending', 'sent', 'partial', 'failed', 'no_devices', 'nothing_new')),
  -- Expo push tickets ({id, token}) awaiting a receipt check; the digest job
  -- checks them on a later run (Expo recommends ~15 minutes after sending)
  -- and drops tokens whose device is no longer registered.
  push_tickets jsonb not null default '[]',
  receipts_checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, digest_date)
);

alter table public.daily_digests enable row level security;

create policy "daily_digests_select_own" on public.daily_digests
  for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- build_digest: what's new for a user since p_since, mirroring the app's
-- Today rules (apps/mobile/src/lib/eligibility.ts + job-facts.ts):
--   verified = eligible (worldwide, or the user's country is listed) and
--              trust >= 70
--   partial  = anything else match_jobs_for_user lets through
-- and the Tracker's "Needs attention" rules (follow-ups due, saved jobs
-- closing within 7 days). p_today is the user's local date.
--
-- SECURITY INVOKER: the digest job calls it as service role; a signed-in user
-- can call it for themselves (the Digest screen's preview), and for anyone
-- else RLS hides the profile and applications so it returns empty counts.
create or replace function public.build_digest(
  p_user_id uuid,
  p_since timestamptz,
  p_today date,
  p_limit integer default 5
)
returns jsonb
language plpgsql
stable
as $$
declare
  v_country_code text;
  v_new jsonb;
  v_follow_ups jsonb;
  v_closing jsonb;
begin
  select p.country_code into v_country_code
  from public.profiles p
  where p.user_id = p_user_id;

  with matched as (
    select m.job_id, m.similarity
    from public.match_jobs_for_user(p_user_id, 300) m
  ),
  fresh as (
    select j.id, j.title, c.name as company, j.category, j.trust_score,
           j.expires_at, mt.similarity,
           (j.remote_scope = 'worldwide'
             or (v_country_code is not null and v_country_code = any(j.remote_countries))) as eligible
    from matched mt
    join public.jobs j on j.id = mt.job_id
    left join public.companies c on c.id = j.company_id
    where coalesce(j.first_seen_at, j.posted_at) > p_since
      -- a job new to Sperova but posted weeks ago isn't news
      and coalesce(j.posted_at, j.first_seen_at) >= now() - interval '14 days'
  ),
  ranked as (
    select f.*,
           (f.eligible and coalesce(f.trust_score, 0) >= 70) as verified
    from fresh f
  )
  select jsonb_build_object(
    'new_total', count(*),
    'verified_new', count(*) filter (where verified),
    'by_category', jsonb_build_object(
      'ai_ml', count(*) filter (where category = 'ai_ml'),
      'data', count(*) filter (where category = 'data'),
      'software', count(*) filter (where category = 'software')
    ),
    'top', coalesce((
      select jsonb_agg(t order by t.verified desc, t.similarity desc)
      from (
        select r.id as job_id, r.title, r.company, r.category, r.verified,
               round(r.similarity::numeric, 3) as similarity,
               r.expires_at
        from ranked r
        order by r.verified desc, r.similarity desc
        limit p_limit
      ) t
    ), '[]'::jsonb)
  )
  into v_new
  from ranked;

  select coalesce(jsonb_agg(jsonb_build_object(
           'application_id', a.id, 'job_id', j.id, 'title', j.title,
           'company', c.name, 'follow_up_on', a.follow_up_on)
           order by a.follow_up_on), '[]'::jsonb)
  into v_follow_ups
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join public.companies c on c.id = j.company_id
  where a.user_id = p_user_id
    and a.status not in ('offer', 'rejected')
    and a.follow_up_on is not null
    and a.follow_up_on <= p_today;

  select coalesce(jsonb_agg(jsonb_build_object(
           'application_id', a.id, 'job_id', j.id, 'title', j.title,
           'company', c.name, 'deadline', a.deadline)
           order by a.deadline), '[]'::jsonb)
  into v_closing
  from public.applications a
  join public.jobs j on j.id = a.job_id
  left join public.companies c on c.id = j.company_id
  where a.user_id = p_user_id
    and a.status = 'saved'
    and a.deadline between p_today and p_today + 7;

  return v_new || jsonb_build_object(
    'since', p_since,
    'follow_ups_due', v_follow_ups,
    'closing_soon', v_closing
  );
end;
$$;

revoke all on function public.build_digest(uuid, timestamptz, date, integer) from public, anon;
grant execute on function public.build_digest(uuid, timestamptz, date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- users_due_for_digest: users whose local clock is in their digest window
-- (digest_hour up to 3 hours after, so a delayed or skipped hourly run still
-- delivers, but never in the middle of the night) and who don't yet have a
-- digest for their local date. Invalid timezones are skipped rather than
-- failing the whole query. Service role only.
create or replace function public.users_due_for_digest(p_now timestamptz default now())
returns table (
  user_id uuid,
  local_date date,
  timezone text,
  since timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select u.id,
         (p_now at time zone u.timezone)::date,
         u.timezone,
         coalesce(
           (select max(d.created_at) from public.daily_digests d where d.user_id = u.id),
           p_now - interval '24 hours'
         )
  from public.users u
  join public.profiles p on p.user_id = u.id and p.embedding is not null
  where u.digest_enabled
    and u.timezone in (select name from pg_timezone_names)
    and extract(hour from (p_now at time zone u.timezone)) >= u.digest_hour
    and extract(hour from (p_now at time zone u.timezone)) < u.digest_hour + 3
    and not exists (
      select 1 from public.daily_digests d
      where d.user_id = u.id
        and d.digest_date = (p_now at time zone u.timezone)::date
    );
$$;

revoke all on function public.users_due_for_digest(timestamptz) from public, anon, authenticated;
