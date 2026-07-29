import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { JobAdapter, NormalizedJob } from "@sperova/shared";
import { runPipeline } from "./pipeline.js";
import { createAdminClient } from "./supabase-client.js";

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
    expect(rows![0]!.trust_score).toBeNull();
    expect(rows![0]!.embedding).toBeNull();

    const { data: companies } = await admin.from("companies").select().eq("name", companyName);
    expect(companies).toHaveLength(1);
    expect(rows!.every((r) => r.company_id === companies![0]!.id)).toBe(true);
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
