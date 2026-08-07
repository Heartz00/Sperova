import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { JobAdapter, NormalizedJob } from "@sperova/shared";
import { runPipeline } from "./pipeline.js";
import { createAdminClient } from "./supabase-client.js";
import { backfillMissingTrustScores } from "./stages/backfill-trust.js";

const admin = createAdminClient();
const runId = Date.now();
const source = `pipeline-test-${runId}`;
const companyName = `Pipeline Test Co ${runId}`;

function fakeAdapter(jobs: NormalizedJob[]): JobAdapter {
  return {
    source,
    cadenceHours: 1, // so the 3-cycle stale threshold is 3 hours -- easy to simulate
    async run() {
      return { source, jobs, errors: [] };
    },
  };
}

function job(overrides: Partial<NormalizedJob>): NormalizedJob {
  return {
    source,
    sourceJobId: "1",
    companyName,
    title: "Backend Engineer",
    description: "Build things.",
    location: "Remote",
    isRemote: true,
    applyUrl: "https://pipeline-test.example.com/apply",
    ...overrides,
  };
}

afterAll(async () => {
  await admin.from("jobs").delete().eq("source", source);
  await admin.from("companies").delete().eq("name", companyName);

  const throwingSource = `pipeline-test-throw-${runId}`;
  await admin.from("jobs").delete().eq("source", throwingSource);
});

describe("runPipeline", () => {
  it("inserts new jobs and creates the company once", async () => {
    const jobA = job({ sourceJobId: "a", title: "Backend Engineer" });
    const jobB = job({ sourceJobId: "b", title: "Frontend Engineer" });

    const summary = await runPipeline([fakeAdapter([jobA, jobB])]);

    expect(summary.inserted).toBe(2);
    expect(summary.updated).toBe(0);
    expect(summary.sources[0]!.errors).toEqual([]);

    const { data: rows } = await admin.from("jobs").select().eq("source", source).order("source_job_id");
    expect(rows).toHaveLength(2);
    expect(rows![0]!.status).toBe("live");
    expect(rows![0]!.trust_score).toBeGreaterThanOrEqual(0);
    expect(rows![0]!.trust_score).toBeLessThanOrEqual(100);
    expect(rows![0]!.trust_reasons).toHaveLength(5);
    // Embedding is either a real 384-dim vector or null if the Edge Function
    // call degraded gracefully (see docs/DECISIONS.md) -- not asserted
    // strictly here; the dedicated embedding test below asserts it directly.

    const { data: companies } = await admin.from("companies").select().eq("name", companyName);
    expect(companies).toHaveLength(1);
    expect(rows!.every((r) => r.company_id === companies![0]!.id)).toBe(true);
  });

  it(
    "embeds jobs with a real 384-dim vector",
    async () => {
      const jobA = job({ sourceJobId: "embed-check", title: "Data Scientist" });
      await runPipeline([fakeAdapter([jobA])]);

      const { data: row } = await admin
        .from("jobs")
        .select("embedding")
        .eq("source", source)
        .eq("source_job_id", "embed-check")
        .single();

      // The embed-text Edge Function's free-tier worker has empirically hit
      // transient resource limits under load (docs/DECISIONS.md); the
      // pipeline degrades gracefully rather than crashing, so this can't
      // assert non-null on the first attempt alone -- it retries the
      // backfill path, which is exactly the real recovery mechanism.
      let embedding = row?.embedding;
      for (let i = 0; i < 3 && !embedding; i++) {
        const { backfillMissingEmbeddings } = await import("./stages/backfill-embed.js");
        await backfillMissingEmbeddings(admin, { source });
        const { data: retried } = await admin
          .from("jobs")
          .select("embedding")
          .eq("source", source)
          .eq("source_job_id", "embed-check")
          .single();
        embedding = retried?.embedding;
      }

      expect(embedding).not.toBeNull();
      const parsed = typeof embedding === "string" ? JSON.parse(embedding) : embedding;
      expect(parsed).toHaveLength(384);
    },
    60000
  );

  it("does not crash on two fetched jobs sharing the same source_job_id", async () => {
    // Regression: an aggregator source (Adzuna/JSearch) returning
    // overlapping results across pages produced two rows with the same
    // (source, source_job_id) but different title/location -- different
    // enough that the fuzzy (company, title, location) dedupe didn't
    // collapse them, which crashed the whole upsert with a Postgres
    // "ON CONFLICT DO UPDATE command cannot affect row a second time" error.
    const dupA = job({ sourceJobId: "same-id", title: "Warehouse Associate", location: "Dallas, TX" });
    const dupB = job({ sourceJobId: "same-id", title: "Warehouse Associate II", location: "Fort Worth, TX" });

    const summary = await runPipeline([fakeAdapter([dupA, dupB])]);
    expect(summary.sources[0]!.errors).toEqual([]);

    const { data: rows } = await admin.from("jobs").select().eq("source", source).eq("source_job_id", "same-id");
    expect(rows).toHaveLength(1);
  });

  it("collapses near-duplicate postings within one fetch to a single row", async () => {
    // Same (company, title, location) under two different source_job_ids --
    // the fuzzy dedupe key (spec section 4.1 step 3) should treat these as
    // the same role and keep only one.
    const dup1 = job({ sourceJobId: "dup-1", title: "Data Analyst", location: "Austin, TX" });
    const dup2 = job({ sourceJobId: "dup-2", title: "Data Analyst", location: "Austin, TX" });

    const summary = await runPipeline([fakeAdapter([dup1, dup2])]);

    expect(summary.totalFetched).toBe(2);
    expect(summary.totalDeduped).toBeLessThan(2);

    const { data: rows } = await admin
      .from("jobs")
      .select()
      .eq("source", source)
      .eq("title", "Data Analyst");
    expect(rows).toHaveLength(1);
  });

  it("scores a role posted in many locations at once lower (ghost-job signal)", async () => {
    const spread = Array.from({ length: 15 }, (_, i) =>
      job({ sourceJobId: `spread-${i}`, title: "Remote Data Entry Clerk", location: `City ${i}` })
    );
    const normal = job({ sourceJobId: "normal-role", title: "Staff Accountant", location: "Columbus, OH" });

    await runPipeline([fakeAdapter([...spread, normal])]);

    const { data: spreadRows } = await admin.from("jobs").select("trust_score").eq("source", source).like("source_job_id", "spread-%");
    const { data: normalRow } = await admin
      .from("jobs")
      .select("trust_score")
      .eq("source", source)
      .eq("source_job_id", "normal-role")
      .single();

    expect(spreadRows!.every((r) => r.trust_score! < normalRow!.trust_score!)).toBe(true);
  });

  it("scores down a job description with obvious scam-pattern language", async () => {
    const scammy = job({
      sourceJobId: "scammy",
      title: "Easy Remote Work",
      description:
        "Great opportunity! A small registration fee is required before you start. Contact us on WhatsApp only for next steps.",
    });
    const clean = job({
      sourceJobId: "clean",
      title: "Backend Engineer II",
      description: "We are looking for a backend engineer with 3+ years of experience in Node.js and PostgreSQL.",
    });

    await runPipeline([fakeAdapter([scammy, clean])]);

    const { data: rows } = await admin
      .from("jobs")
      .select("source_job_id, trust_score, trust_reasons")
      .eq("source", source)
      .in("source_job_id", ["scammy", "clean"]);
    const byId = Object.fromEntries(rows!.map((r) => [r.source_job_id, r]));

    expect(byId["scammy"].trust_score).toBeLessThan(byId["clean"].trust_score);
    const scamReason = byId["scammy"].trust_reasons.find((r: { signal: string }) => r.signal === "scam_pattern");
    expect(scamReason.score).toBeLessThan(scamReason.maxScore);
  });

  it("is idempotent: re-running with the same jobs updates instead of duplicating", async () => {
    const jobA = job({ sourceJobId: "a", title: "Backend Engineer" });
    const jobB = job({ sourceJobId: "b", title: "Frontend Engineer" });

    const { data: before } = await admin
      .from("jobs")
      .select("last_seen_at")
      .eq("source", source)
      .eq("source_job_id", "a")
      .single();

    await new Promise((r) => setTimeout(r, 1100)); // ensure a distinct timestamp

    const summary = await runPipeline([fakeAdapter([jobA, jobB])]);
    expect(summary.inserted).toBe(0);
    expect(summary.updated).toBe(2);

    const { data: rows } = await admin.from("jobs").select().eq("source", source).in("source_job_id", ["a", "b"]);
    expect(rows).toHaveLength(2); // still just these two rows, not four

    const { data: after } = await admin
      .from("jobs")
      .select("last_seen_at")
      .eq("source", source)
      .eq("source_job_id", "a")
      .single();
    expect(new Date(after!.last_seen_at).getTime()).toBeGreaterThan(new Date(before!.last_seen_at).getTime());
  });

  it("expires a job that stops appearing in the source after 3 missed cycles", async () => {
    // Backdate job "a" as if it hasn't been seen in over 3 cadence cycles
    // (cadenceHours=1 -> stale after 3h); job "b" keeps appearing normally.
    const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    await admin.from("jobs").update({ last_seen_at: fourHoursAgo }).eq("source", source).eq("source_job_id", "a");

    const jobB = job({ sourceJobId: "b", title: "Frontend Engineer" });
    const summary = await runPipeline([fakeAdapter([jobB])]);

    expect(summary.sources[0]!.expired).toBeGreaterThanOrEqual(1);

    const { data: rows } = await admin.from("jobs").select("source_job_id, status").eq("source", source);
    const byId = Object.fromEntries(rows!.map((r) => [r.source_job_id, r.status]));
    expect(byId["a"]).toBe("expired");
    expect(byId["b"]).toBe("live");
  });

  it("backfills trust scores for live jobs a previous run left unscored", async () => {
    // Simulates a job inserted by an older run (or a source with rotating
    // results that just didn't reappear) that never got a trust_score.
    const { data: inserted } = await admin
      .from("jobs")
      .insert({
        source,
        source_job_id: "needs-backfill",
        title: "Operations Coordinator",
        description: "We are looking for an operations coordinator to join our growing team.",
        description_hash: `backfill-${runId}`,
        apply_url: "https://pipeline-test.example.com/backfill",
        status: "live",
        trust_score: null,
      })
      .select()
      .single();
    expect(inserted!.trust_score).toBeNull();

    // Scoped to this test's own source so the assertion is deterministic
    // regardless of how large the real (unscoped) global backlog is.
    const backfilledCount = await backfillMissingTrustScores(admin, { source });
    expect(backfilledCount).toBeGreaterThanOrEqual(1);

    const { data: after } = await admin
      .from("jobs")
      .select("trust_score, trust_reasons")
      .eq("source", source)
      .eq("source_job_id", "needs-backfill")
      .single();
    expect(after!.trust_score).not.toBeNull();
    expect(after!.trust_reasons).toHaveLength(5);
  });

  it("keeps running other sources when one adapter throws", async () => {
    const throwingSource = `pipeline-test-throw-${runId}`;
    const throwingAdapter: JobAdapter = {
      source: throwingSource,
      cadenceHours: 1,
      async run() {
        throw new Error("simulated source outage");
      },
    };
    const workingJob = job({ sourceJobId: "resilience-check", title: "QA Engineer" });

    const summary = await runPipeline([throwingAdapter, fakeAdapter([workingJob])]);

    const throwingSummary = summary.sources.find((s) => s.source === throwingSource)!;
    expect(throwingSummary.errors).toEqual(["simulated source outage"]);

    const workingSummary = summary.sources.find((s) => s.source === source)!;
    expect(workingSummary.errors).toEqual([]);

    const { data: rows } = await admin
      .from("jobs")
      .select()
      .eq("source", source)
      .eq("source_job_id", "resilience-check");
    expect(rows).toHaveLength(1);
  });
});
