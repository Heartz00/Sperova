// One-off catch-up for a large existing backlog (e.g. the very first run
// after adding embeddings to an already-populated catalog). The steady-state
// pipeline only nibbles DEFAULT_SELECT_LIMIT rows per run to avoid
// overloading the free-tier Edge Function; this loops with a larger batch
// until the backlog is drained, logging progress as it goes.
//
// Usage: npx tsx src/backfill-embeddings.ts

import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAdminClient } from "./supabase-client.js";
import { backfillMissingEmbeddings } from "./stages/backfill-embed.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });
config({ path: path.resolve(__dirname, "..", ".env") });

const admin = createAdminClient();
const LIMIT_PER_CALL = 200;
const MAX_ROUNDS = 300; // safety cap: 300 * 200 = 60,000 capacity

let totalEmbedded = 0;
for (let round = 1; round <= MAX_ROUNDS; round++) {
  const embedded = await backfillMissingEmbeddings(admin, { limit: LIMIT_PER_CALL });
  totalEmbedded += embedded;
  console.log(`round ${round}: embedded ${embedded} (total ${totalEmbedded})`);

  if (embedded === 0) {
    // Ambiguous on its own: could mean "nothing left" or "this round's
    // batches all failed transiently." Check the real remaining count
    // before deciding whether to stop or pause-and-retry.
    const { count } = await admin
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "live")
      .is("embedding", null);
    if (!count) {
      console.log("no jobs left unembedded -- done.");
      break;
    }
    console.log(`${count} jobs still unembedded after a failed round, pausing before retry...`);
    await new Promise((r) => setTimeout(r, 5000));
  }
}
console.log(`finished. total embedded this run: ${totalEmbedded}`);
