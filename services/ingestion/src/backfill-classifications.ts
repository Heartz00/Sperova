// One-off: classifies (category + remote eligibility) live jobs ingested
// before the classify stage existed. Safe to re-run; it only touches rows
// whose remote_scope is still null.
//
// Usage: npx tsx src/backfill-classifications.ts

import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAdminClient } from "./supabase-client.js";
import { backfillClassifications } from "./stages/classify.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });
config({ path: path.resolve(__dirname, "..", ".env") });

const admin = createAdminClient();
let total = 0;
for (;;) {
  const n = await backfillClassifications(admin, { limit: 500 });
  if (n === 0) break;
  total += n;
  console.log(`classified ${total} so far`);
}
console.log(`done. classified ${total} jobs.`);
