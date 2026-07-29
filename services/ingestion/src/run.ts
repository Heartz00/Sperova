import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "./pipeline.js";
import { adapters } from "./adapters/registry.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Local dev convenience: reuse the same project credentials already sitting
// in supabase/.env. In CI, SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY come
// from GitHub Actions secrets instead, and this file won't exist -- dotenv
// no-ops silently rather than throwing when the path is missing.
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });

/**
 * Cadence tiers, matched to each adapter's declared cadenceHours (spec
 * section 4.1: high-churn sources hourly, others every 6h, full refresh
 * daily). One script, three cron triggers -- see .github/workflows/ingest.yml.
 */
const TIER_HOURS: Record<string, number> = { hourly: 1, six_hourly: 6, daily: 24 };

const tier = process.env.INGEST_TIER ?? "all";
const selected =
  tier === "all"
    ? adapters
    : adapters.filter((a) => a.cadenceHours === TIER_HOURS[tier]);

if (tier !== "all" && !(tier in TIER_HOURS)) {
  console.error(`Unknown INGEST_TIER "${tier}" -- expected one of: all, ${Object.keys(TIER_HOURS).join(", ")}`);
  process.exit(1);
}

if (selected.length === 0) {
  console.warn(
    `No adapters registered for tier "${tier}" -- see services/ingestion/src/adapters/registry.ts (${adapters.length} total registered)`
  );
}

const summary = await runPipeline(selected);
console.log(JSON.stringify(summary, null, 2));

const hadErrors = summary.sources.some((s) => s.errors.length > 0);
process.exit(hadErrors ? 1 : 0);
