import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Deletes jobs that expired more than a week ago, keeping any a user saved,
 * applied to or practised an interview for. Returns how many were deleted.
 */
export async function purgeExpiredJobs(admin: SupabaseClient, { limit = 2000 }: { limit?: number } = {}): Promise<number> {
  const { data, error } = await admin.rpc("purge_expired_jobs", { p_older_than: "7 days", p_limit: limit });
  if (error) throw new Error(`purge_expired_jobs: ${error.message}`);
  return (data as number) ?? 0;
}
