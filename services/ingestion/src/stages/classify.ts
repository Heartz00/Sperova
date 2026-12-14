import type { SupabaseClient } from "@supabase/supabase-js";
import { inferJobCategory, inferRemoteEligibility, type NormalizedJob } from "@sperova/shared";
import { mapWithConcurrency } from "../lib/http.js";

/**
 * Pure, synchronous enrichment: job family (for the category filter) and
 * remote-hiring eligibility (so "remote" postings that only hire in one
 * country stop reaching job seekers elsewhere). No network calls, so it
 * runs on every job in every run.
 */
export function attachClassifications(jobs: NormalizedJob[]): void {
  for (const job of jobs) {
    job.category = inferJobCategory(job.title);
    // Keep an adapter's source-stated eligibility; it beats any inference.
    job.remoteEligibility ??= inferRemoteEligibility({
      isRemote: job.isRemote,
      title: job.title,
      location: job.location,
      country: job.country,
      description: job.description,
    });
  }
}

/**
 * Classifies live jobs stored before this stage existed (remote_scope is
 * null). Returns how many rows were updated; 0 means nothing is left.
 */
export async function backfillClassifications(admin: SupabaseClient, { limit = 500 } = {}): Promise<number> {
  const { data: rows, error } = await admin
    .from("jobs")
    .select("id, title, location, country, is_remote, description")
    .eq("status", "live")
    .is("remote_scope", null)
    .limit(limit);
  if (error) throw error;
  if (!rows || rows.length === 0) return 0;

  // One PATCH per row (a partial upsert would trip NOT NULL columns on the
  // insert path), so run several at once.
  await mapWithConcurrency(rows, 12, async (row) => {
    const e = inferRemoteEligibility({ isRemote: row.is_remote, title: row.title, location: row.location, country: row.country, description: row.description });
    const { error: updateError } = await admin
      .from("jobs")
      .update({
        category: inferJobCategory(row.title),
        remote_scope: e.scope,
        remote_countries: e.countries,
        eligibility_evidence: e.evidence,
      })
      .eq("id", row.id);
    if (updateError) throw updateError;
  });
  return rows.length;
}
