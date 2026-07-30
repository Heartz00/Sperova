import type { SupabaseClient } from "@supabase/supabase-js";
import { combineTrustScore } from "@sperova/shared";
import { computeTrustReasons, duplicateLocationCounts } from "./trust.js";
import { mapWithConcurrency } from "../lib/http.js";

interface BackfillRow {
  id: string;
  source: string;
  title: string;
  description: string;
  apply_url: string;
  posted_at: string | null;
  salary_min: number | null;
  salary_max: number | null;
  location: string | null;
  companies: { name: string | null; domain: string | null } | null;
}

const BATCH_SIZE = 1000;

/**
 * Trust-scores any live job still missing a score -- not every job that was
 * ever inserted reappears in every run (Adzuna/JSearch return rotating
 * query-based results, not a stable catalog like the ATS sources), so a job
 * scored in one run can simply not be touched by the next. Without this
 * pass those rows would stay null forever, violating "every job scored"
 * (spec Build Order step 4's acceptance criterion). Reads straight from the
 * DB rather than re-fetching from the source.
 */
export async function backfillMissingTrustScores(
  admin: SupabaseClient,
  options?: { source?: string }
): Promise<number> {
  let query = admin
    .from("jobs")
    .select("id, source, title, description, apply_url, posted_at, salary_min, salary_max, location, companies(name, domain)")
    .eq("status", "live")
    .is("trust_score", null)
    .limit(BATCH_SIZE);
  if (options?.source) query = query.eq("source", options.source);

  const { data, error } = await query.returns<BackfillRow[]>();
  if (error) throw error;
  if (!data || data.length === 0) return 0;

  const scorable = data.map((row) => ({
    id: row.id,
    source: row.source,
    companyName: row.companies?.name ?? "Unknown company",
    companyDomain: row.companies?.domain ?? undefined,
    title: row.title,
    description: row.description,
    location: row.location ?? undefined,
    applyUrl: row.apply_url,
    postedAt: row.posted_at ?? undefined,
    salaryMin: row.salary_min ?? undefined,
    salaryMax: row.salary_max ?? undefined,
  }));

  const dupCounts = duplicateLocationCounts(scorable);

  await mapWithConcurrency(scorable, 10, async (job) => {
    const reasons = await computeTrustReasons(job, dupCounts.get(job) ?? 1);
    const trustScore = combineTrustScore(reasons);
    const { error: updateErr } = await admin
      .from("jobs")
      .update({ trust_score: trustScore, trust_reasons: reasons })
      .eq("id", job.id);
    if (updateErr) throw updateErr;
  });

  return scorable.length;
}
