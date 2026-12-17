import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Marks a source's live jobs as expired once they haven't been seen in 3
 * cycles at that source's fetch cadence (spec section 4.1, step 7: "not seen
 * in 3 consecutive runs"). Doesn't delete -- an expired job is shown as
 * expired rather than silently vanishing. stages/purge.ts deletes it a week
 * later unless it's in someone's Tracker, which keeps it for good.
 */
export async function expireStaleJobs(
  admin: SupabaseClient,
  source: string,
  cadenceHours: number,
  now: Date = new Date(),
  { bySourceDate = false }: { bySourceDate?: boolean } = {}
): Promise<number> {
  // Any job whose own closing date has passed is expired, whatever the source.
  const { data: pastDeadline, error: deadlineError } = await admin
    .from("jobs")
    .update({ status: "expired" })
    .eq("source", source)
    .eq("status", "live")
    .lt("expires_at", now.toISOString())
    .select("id");
  if (deadlineError) throw deadlineError;

  // Sources that only expose a recent window: absence from a fetch says
  // nothing, so only the closing date (above) expires them -- unless they
  // never published one, in which case fall back to a generous 30 days.
  const missedFor = bySourceDate ? 30 * 24 : cadenceHours * 3;
  const staleBefore = new Date(now.getTime() - missedFor * 60 * 60 * 1000).toISOString();

  let query = admin.from("jobs").update({ status: "expired" }).eq("source", source).eq("status", "live").lt("last_seen_at", staleBefore);
  if (bySourceDate) query = query.is("expires_at", null);
  const { data, error } = await query.select("id");
  if (error) throw error;

  return (pastDeadline?.length ?? 0) + (data?.length ?? 0);
}
