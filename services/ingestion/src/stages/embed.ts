import type { SupabaseClient } from "@supabase/supabase-js";
import type { NormalizedJob } from "@sperova/shared";
import { embedBatch } from "../lib/embeddings.js";

// Title + the first ~500 chars of description captures the core semantic
// content of a posting (role, seniority, core responsibilities) -- the
// free-tier Edge Function worker's real compute ceiling depends on total
// batch payload size, empirically measured well below what the full
// (sometimes multi-KB) description would cost. See docs/DECISIONS.md.
const MAX_DESCRIPTION_CHARS = 500;

// Kept conservative -- empirically, batches of realistic-length job text
// start failing well before embed-text's own MAX_BATCH=100 cap (see
// docs/DECISIONS.md for the measurements). The threshold itself is noisy
// (shared, variable-capacity free-tier infra, not a clean deterministic
// limit), so this sits with real margin below the observed failure point
// rather than chasing an exact number.
const BATCH_SIZE = 5;

export function embeddingInput(title: string, description: string): string {
  return `${title}\n\n${description.slice(0, MAX_DESCRIPTION_CHARS)}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Embed stage (spec section 4.1 step 6): attaches a 384-dim gte-small
 * embedding to each job, via the embed-text Edge Function. Runs after
 * trust-scoring, before upsert.
 *
 * A batch failing even after embedBatch's own retries must not crash the
 * whole pipeline run -- those jobs simply keep embedding unset (upserted as
 * null) and get caught by the backfill-embed stage on a later run. Mirrors
 * the graceful-degradation treatment already given to source adapters and
 * the scam classifier (spec section 9): one flaky piece degrades gracefully
 * rather than taking down everything else that succeeded.
 */
export async function attachEmbeddings(admin: SupabaseClient, jobs: NormalizedJob[]): Promise<void> {
  for (const batch of chunk(jobs, BATCH_SIZE)) {
    const texts = batch.map((job) => embeddingInput(job.title, job.description));
    try {
      const embeddings = await embedBatch(admin, texts);
      batch.forEach((job, i) => {
        job.embedding = embeddings[i];
      });
    } catch (err) {
      console.warn(
        `embed-text failed for a batch of ${batch.length} jobs, leaving embedding unset (will retry via backfill): ${err instanceof Error ? err.message : err}`
      );
    }
  }
}
