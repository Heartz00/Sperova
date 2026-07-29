import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Marks a source's live jobs as expired once they haven't been seen in 3
 * cycles at that source's fetch cadence (spec section 4.1, step 7: "not seen
 * in 3 consecutive runs"). Never deletes -- expired rows stay for tracker
 * history, and a stale apply link must never be silently swapped for "gone"
 * instead of shown as expired.
 */
export async function expireStaleJobs(
  admin: SupabaseClient,
  source: string,
  cadenceHours: number,
  now: Date = new Date()
): Promise<number> {
  const staleBefore = new Date(now.getTime() - cadenceHours * 3 * 60 * 60 * 1000).toISOString();

  const { data, error } = await admin
    .from("jobs")
    .update({ status: "expired" })
    .eq("source", source)
    .eq("status", "live")
    .lt("last_seen_at", staleBefore)
    .select("id");
  if (error) throw error;

  return data?.length ?? 0;
}
