import type { SupabaseClient } from "@supabase/supabase-js";
import { embedBatch } from "../lib/embeddings.js";
import { embeddingInput } from "./embed.js";

interface BackfillRow {
  id: string;
  title: string;
  description: string;
}

// Kept small -- this runs at the tail of every pipeline invocation, and
// each row costs a real Edge Function round-trip. A big backlog (e.g. the
// very first backfill after adding embeddings to an existing catalog)
// drains gradually over many runs at this rate; for a one-off large catch-up,
// call this in a loop with a larger `limit` from a dedicated script instead
// of raising the steady-state default (see scripts/backfill-embeddings.mjs).
const DEFAULT_SELECT_LIMIT = 40;
const BATCH_SIZE = 5; // matches embed.ts -- see docs/DECISIONS.md for the measurements behind this number

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Embeds any live job still missing an embedding -- same rationale as
 * backfillMissingTrustScores (docs/DECISIONS.md): Adzuna/JSearch results
 * rotate, so a job embedded in one run can go untouched in the next, and a
 * batch that failed even after embedBatch's retries leaves its jobs
 * unembedded rather than crashing the run. Returns the count actually
 * embedded (not the count attempted -- a failed chunk isn't counted).
 */
export async function backfillMissingEmbeddings(
  admin: SupabaseClient,
  options?: { source?: string; limit?: number }
): Promise<number> {
  let query = admin
    .from("jobs")
    .select("id, title, description")
    .eq("status", "live")
    .is("embedding", null)
    .limit(options?.limit ?? DEFAULT_SELECT_LIMIT);
  if (options?.source) query = query.eq("source", options.source);

  const { data, error } = await query.returns<BackfillRow[]>();
  if (error) throw error;
  if (!data || data.length === 0) return 0;

  let embedded = 0;
  const batches = chunk(data, BATCH_SIZE);
  for (let i = 0; i < batches.length; i++) {
    // Small extra safety margin on top of the reduced BATCH_SIZE/text length
    // (the real fix -- see docs/DECISIONS.md); a short gap between calls
    // doesn't hurt on a script that's expected to take a while regardless.
    if (i > 0) await new Promise((r) => setTimeout(r, 500));

    const batch = batches[i]!;
    try {
      const embeddings = await embedBatch(
        admin,
        batch.map((row) => embeddingInput(row.title, row.description))
      );
      await Promise.all(
        batch.map(async (row, j) => {
          const { error: updateErr } = await admin.from("jobs").update({ embedding: embeddings[j] }).eq("id", row.id);
          if (updateErr) throw updateErr;
        })
      );
      embedded += batch.length;
    } catch (err) {
      console.warn(`embed-text backfill failed for a batch of ${batch.length} jobs, will retry next run: ${err instanceof Error ? err.message : err}`);
    }
  }
  return embedded;
}
