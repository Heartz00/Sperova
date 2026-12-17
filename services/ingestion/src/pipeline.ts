import type { JobAdapter, NormalizedJob } from "@sperova/shared";
import { createAdminClient } from "./supabase-client.js";
import { dedupeNormalizedJobs } from "./stages/dedupe.js";
import { attachClassifications, backfillClassifications } from "./stages/classify.js";
import { attachTrustScores } from "./stages/trust.js";
import { backfillMissingTrustScores } from "./stages/backfill-trust.js";
import { attachEmbeddings } from "./stages/embed.js";
import { backfillMissingEmbeddings } from "./stages/backfill-embed.js";
import { purgeExpiredJobs } from "./stages/purge.js";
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
  trustBackfilled: number;
  embedBackfilled: number;
  classifyBackfilled: number;
  purged: number;
}

/**
 * Fetch -> dedupe -> classify -> trust-score -> embed -> upsert -> expire (spec section
 * 4.1). Enrich (skill extraction) isn't here yet -- deferred, no Build
 * Order step owns it yet.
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
  attachClassifications(deduped);
  await attachTrustScores(deduped);
  await attachEmbeddings(admin, deduped);
  const { inserted, updated } = await upsertJobs(admin, deduped);

  for (const adapter of adapters) {
    const summary = sourceSummaries.find((s) => s.source === adapter.source)!;
    summary.expired = await expireStaleJobs(admin, adapter.source, adapter.cadenceHours, new Date(), {
      bySourceDate: adapter.expiresBySourceDate,
    });
  }

  // Catches jobs left unscored by a previous run that never got re-touched
  // (Adzuna/JSearch results rotate, not a stable catalog) -- see
  // docs/DECISIONS.md. Runs once per pipeline invocation, capped at 1000
  // rows so a large backlog can't blow out a single run's duration.
  const trustBackfilled = await backfillMissingTrustScores(admin);
  const embedBackfilled = await backfillMissingEmbeddings(admin);
  // Pure regex work, so a bigger per-run cap than the network-bound backfills.
  const classifyBackfilled = await backfillClassifications(admin, { limit: 2000 });
  // Free-plan database: delete jobs a week after they expire, except ones in
  // someone's Tracker (see 20261214110000_purge_expired_jobs.sql). Capped per
  // run so autovacuum can keep reusing the space instead of the table growing.
  const purged = await purgeExpiredJobs(admin);

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    sources: sourceSummaries,
    totalFetched: allJobs.length,
    totalDeduped: deduped.length,
    inserted,
    updated,
    trustBackfilled,
    embedBackfilled,
    classifyBackfilled,
    purged,
  };
}
