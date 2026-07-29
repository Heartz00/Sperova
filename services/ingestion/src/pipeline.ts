import type { JobAdapter, NormalizedJob } from "@sperova/shared";
import { createAdminClient } from "./supabase-client.js";
import { dedupeNormalizedJobs } from "./stages/dedupe.js";
import { upsertJobs } from "./stages/upsert.js";
import { expireStaleJobs } from "./stages/expire.js";

export interface SourceSummary {
  source: string;
  fetched: number;
  errors: string[];
  expired: number;
}

export interface RunSummary {
  startedAt: string;
  finishedAt: string;
  sources: SourceSummary[];
  totalFetched: number;
  totalDeduped: number;
  inserted: number;
  updated: number;
}

/**
 * Fetch -> dedupe -> upsert -> expire (spec section 4.1). Enrich/embed/
 * trust-score stages aren't here yet -- deferred to the Build Order steps
 * that own them (trust scoring, embeddings + matching); jobs land with
 * trust_score and embedding left null in the meantime.
 *
 * One source failing must not take the others down -- graceful degradation
 * per spec section 9 -- so every adapter's run() is isolated with
 * Promise.allSettled rather than awaited in sequence.
 */
export async function runPipeline(adapters: JobAdapter[]): Promise<RunSummary> {
  const admin = createAdminClient();
  const startedAt = new Date().toISOString();

  const allJobs: NormalizedJob[] = [];
  const sourceSummaries: SourceSummary[] = [];

  const results = await Promise.allSettled(adapters.map((adapter) => adapter.run()));

  results.forEach((result, i) => {
    const adapter = adapters[i]!;
    if (result.status === "fulfilled") {
      allJobs.push(...result.value.jobs);
      sourceSummaries.push({
        source: adapter.source,
        fetched: result.value.jobs.length,
        errors: result.value.errors.map((e) => e.message),
        expired: 0,
      });
    } else {
      sourceSummaries.push({
        source: adapter.source,
        fetched: 0,
        errors: [result.reason instanceof Error ? result.reason.message : String(result.reason)],
        expired: 0,
      });
    }
  });

  const deduped = dedupeNormalizedJobs(allJobs);
  const { inserted, updated } = await upsertJobs(admin, deduped);

  for (const adapter of adapters) {
    const summary = sourceSummaries.find((s) => s.source === adapter.source)!;
    summary.expired = await expireStaleJobs(admin, adapter.source, adapter.cadenceHours);
  }

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    sources: sourceSummaries,
    totalFetched: allJobs.length,
    totalDeduped: deduped.length,
    inserted,
    updated,
  };
}
