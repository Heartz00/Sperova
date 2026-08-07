import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Single batch call to embed-text with a couple of quick retries. The
 * free-tier Edge Function worker has empirically returned transient
 * WORKER_RESOURCE_LIMIT errors under sustained call volume (see
 * docs/DECISIONS.md) that did NOT resolve across 5 retries with exponential
 * backoff up to 8s -- whatever the underlying constraint is, waiting longer
 * in-run doesn't help. Fails fast instead: a couple of short retries catch
 * genuinely transient blips, and anything past that gets left for the
 * backfill stage on a later run rather than burning a long retry chain on
 * something that isn't resolving. Throws if all attempts fail; callers
 * decide whether that's fatal for their batch.
 */
export async function embedBatch(admin: SupabaseClient, texts: string[], retries = 2): Promise<number[][]> {
  if (texts.length === 0) return [];

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const { data, error } = await admin.functions.invoke<{ embeddings: number[][] }>("embed-text", {
      body: { texts },
    });
    if (!error && data?.embeddings && data.embeddings.length === texts.length) {
      return data.embeddings;
    }
    lastErr = error ?? new Error(`embed-text returned ${data?.embeddings?.length ?? 0} embeddings for a batch of ${texts.length}`);
    if (attempt < retries) await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
  }
  throw lastErr;
}
