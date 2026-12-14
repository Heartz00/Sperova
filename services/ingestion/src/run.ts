import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runPipeline } from "./pipeline.js";
import { adapters } from "./adapters/registry.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Local dev convenience: reuse the Supabase credentials from supabase/.env
// plus this service's own source-API keys from services/ingestion/.env. In
// CI these all come from GitHub Actions secrets instead, and neither file
// exists -- dotenv no-ops silently rather than throwing when a path is
// missing, and later config() calls don't override already-set vars.
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });
config({ path: path.resolve(__dirname, "..", ".env") });

/**
 * Cadence tiers, matched to each adapter's declared cadenceHours (spec
 * section 4.1: high-churn sources hourly, others every 6h, full refresh
 * daily). One script, three cron triggers -- see .github/workflows/ingest.yml.
 */
const TIER_HOURS: Record<string, number> = { hourly: 1, six_hourly: 6, daily: 24 };

const tier = process.env.INGEST_TIER ?? "all";
// Optional manual filter, e.g. INGEST_SOURCES=himalayas,jobicy to backfill
// newly added sources without refetching everything.
const onlySources = process.env.INGEST_SOURCES?.split(",").map((s) => s.trim()).filter(Boolean);
const selected = (tier === "all" ? adapters : adapters.filter((a) => a.cadenceHours === TIER_HOURS[tier])).filter(
  (a) => !onlySources || onlySources.includes(a.source)
);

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

// Graceful degradation (spec section 9): one source erroring is expected and
// logged, not a CI failure, as long as the run still did useful work overall.
// Only mark the run failed when nothing got inserted or updated at all --
// that's the signal something's actually broken (DB down, every adapter
// failing), not just one known-flaky source.
const didUsefulWork = summary.inserted + summary.updated > 0;
if (!didUsefulWork) {
  console.error("No jobs were inserted or updated this run -- treating as a failure.");
}
process.exit(didUsefulWork ? 0 : 1);
