import type { NormalizedJob, TrustReason } from "@sperova/shared";
import {
  combineTrustScore,
  normalizeCompanyName,
  normalizeTitle,
  scoreDomainIntegrity,
  scoreFreshness,
  scoreGhostSignals,
  scoreScamPatternFallback,
  scoreTransparency,
  tripsScamHeuristic,
} from "@sperova/shared";
import { classifyScamPattern } from "../lib/llm.js";

type ScorableJob = Pick<
  NormalizedJob,
  "source" | "companyName" | "companyDomain" | "title" | "description" | "location" | "applyUrl" | "postedAt" | "salaryMin" | "salaryMax"
>;

/** How many distinct locations each (company, title) appears at within a batch -- the ghost-signal input. */
export function duplicateLocationCounts<T extends Pick<ScorableJob, "companyName" | "title" | "location">>(
  jobs: T[]
): Map<T, number> {
  const locationsByKey = new Map<string, Set<string>>();
  const keyOf = (job: T) => `${normalizeCompanyName(job.companyName)}|${normalizeTitle(job.title)}`;

  for (const job of jobs) {
    const key = keyOf(job);
    const locations = locationsByKey.get(key) ?? new Set<string>();
    locations.add(job.location ?? "");
    locationsByKey.set(key, locations);
  }

  const counts = new Map<T, number>();
  for (const job of jobs) counts.set(job, locationsByKey.get(keyOf(job))!.size);
  return counts;
}

const SCAM_MAX = 15;

export async function scoreScamPattern(description: string): Promise<TrustReason> {
  if (!tripsScamHeuristic(description)) return scoreScamPatternFallback(false);

  const verdict = await classifyScamPattern(description);
  if (!verdict) return scoreScamPatternFallback(true); // heuristic flagged, LLM unavailable/failed

  if (!verdict.isScam) {
    return {
      signal: "scam_pattern",
      score: SCAM_MAX,
      maxScore: SCAM_MAX,
      detail: "Heuristic flag reviewed by the LLM classifier and cleared.",
    };
  }
  return {
    signal: "scam_pattern",
    score: 0,
    maxScore: SCAM_MAX,
    detail: `LLM classifier flagged scam patterns: ${verdict.reasons.join("; ") || "suspicious language detected"}.`,
  };
}

/** All five trust signals for one job (spec section 4.2). Shared by the live pipeline stage and the null-backfill stage. */
export async function computeTrustReasons(job: ScorableJob, duplicateLocationCount: number): Promise<TrustReason[]> {
  return [
    scoreDomainIntegrity(job),
    scoreFreshness(job.postedAt),
    scoreGhostSignals(duplicateLocationCount),
    scoreTransparency(job),
    await scoreScamPattern(job.description),
  ];
}

/**
 * Trust scoring (spec section 4.2). Runs after dedupe, before upsert, and
 * mutates each job's trustScore/trustReasons in place. The scam-pattern
 * classifier only calls the LLM for jobs that already tripped the cheap
 * heuristic pre-filter -- most jobs never incur a call at all.
 */
export async function attachTrustScores(jobs: NormalizedJob[]): Promise<void> {
  const dupCounts = duplicateLocationCounts(jobs);

  await Promise.all(
    jobs.map(async (job) => {
      const reasons = await computeTrustReasons(job, dupCounts.get(job) ?? 1);
      job.trustScore = combineTrustScore(reasons);
      job.trustReasons = reasons;
    })
  );
}
