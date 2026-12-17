-- Retention for expired jobs. The project is on Supabase's Free plan (500 MB
-- database), and on 2026-12-14 it was at 1.1 GB, almost all of it jobs rows
-- that had long expired (~58k of ~85k), each carrying a 384-dim embedding and
-- the full description. Expired jobs never reach Today, the digest or the
-- Market screen, so they are now deleted a week after they expire.
--
-- Kept regardless of age: any job a user saved or applied to (applications
-- cascade on delete, so deleting would erase Tracker history) or practised an
-- interview for. That preserves the reason expire.ts originally never
-- deleted: "expired rows stay for tracker history".
--
-- Called by the ingestion pipeline in small batches so each run's dead rows
-- stay small enough for autovacuum to reuse the space.

create or replace function public.purge_expired_jobs(
  p_older_than interval default interval '7 days',
  p_limit integer default 2000
)
returns integer
language sql
security definer
set search_path = public
as $$
  with doomed as (
    select j.id
    from public.jobs j
    where j.status = 'expired'
      and j.last_seen_at < now() - p_older_than
      and not exists (select 1 from public.applications a where a.job_id = j.id)
      and not exists (select 1 from public.interview_sessions s where s.job_id = j.id)
    limit p_limit
  ),
  deleted as (
    delete from public.jobs j
    using doomed
    where j.id = doomed.id
    returning 1
  )
  select count(*)::integer from deleted;
$$;

revoke all on function public.purge_expired_jobs(interval, integer) from public, anon, authenticated;
