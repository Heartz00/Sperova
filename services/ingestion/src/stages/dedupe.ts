import { dedupeKey, pickPreferredDuplicate, type NormalizedJob } from "@sperova/shared";

/**
 * Collapses the same role posted across multiple sources (spec section 4.1,
 * step 3) down to one entry, keeping whichever is the most direct apply link.
 * Runs once per pipeline run, across every source's combined output.
 */
export function dedupeNormalizedJobs(jobs: NormalizedJob[]): NormalizedJob[] {
  const bestByKey = new Map<string, NormalizedJob>();

  for (const job of jobs) {
    const key = dedupeKey(job);
    const existing = bestByKey.get(key);
    bestByKey.set(key, existing ? pickPreferredDuplicate(existing, job) : job);
  }

  return [...bestByKey.values()];
}
