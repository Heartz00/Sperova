import type { SupabaseClient } from "@supabase/supabase-js";
import type { NormalizedJob } from "@sperova/shared";
import { embedBatch } from "../lib/embeddings.js";

// Title carries most of the semantic signal; a couple thousand chars of
// description is plenty for a meaningful embedding without inflating the
// request payload with the full (sometimes multi-KB) posting text.
const MAX_DESCRIPTION_CHARS = 2000;

// Kept small -- the free-tier Edge Function worker has hit resource limits
// at larger batch sizes under real load (see docs/DECISIONS.md).
const BATCH_SIZE = 20;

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
