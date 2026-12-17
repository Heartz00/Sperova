// Against the live Supabase project, like pipeline.test.ts: a throwaway user
// and five jobs. Asserts on which rows survive, not on the returned count,
// because other expired jobs may be due for purging at the same time.

import { afterAll, beforeAll, expect, it } from "vitest";
import { createAdminClient } from "../supabase-client.js";
import { purgeExpiredJobs } from "./purge.js";

const admin = createAdminClient();
const runId = Date.now();
const source = `purge-test-${runId}`;
const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();

let userId: string;

beforeAll(async () => {
  const { data: created, error } = await admin.auth.admin.createUser({
    email: `${source}@sperova-test.dev`,
    password: "Purge-Test-Password-1!",
    email_confirm: true,
  });
  if (error) throw error;
  userId = created.user!.id;

  const job = (id: string, status: "live" | "expired", lastSeenDaysAgo: number) => ({
    source,
    source_job_id: id,
    title: `Purge Test ${id}`,
    description: "Test job for the expired-job purge.",
    description_hash: `${source}-${id}`,
    apply_url: "https://purge-test.example.com/apply",
    status,
    last_seen_at: daysAgo(lastSeenDaysAgo),
  });
  const { data: jobs, error: jobsErr } = await admin
    .from("jobs")
    .insert([
      job("old-expired", "expired", 8),
      job("recently-expired", "expired", 6),
      job("old-live", "live", 30),
      job("old-expired-tracked", "expired", 30),
      job("old-expired-interviewed", "expired", 30),
    ])
    .select("id, source_job_id");
  if (jobsErr) throw jobsErr;
  const idOf = (key: string) => jobs.find((j) => j.source_job_id === key)!.id;

  const { error: appErr } = await admin
    .from("applications")
    .insert({ user_id: userId, job_id: idOf("old-expired-tracked"), status: "saved" });
  if (appErr) throw appErr;
  const { error: sessionErr } = await admin
    .from("interview_sessions")
    .insert({ user_id: userId, job_id: idOf("old-expired-interviewed") });
  if (sessionErr) throw sessionErr;
});

afterAll(async () => {
  await admin.from("jobs").delete().eq("source", source);
  if (userId) await admin.auth.admin.deleteUser(userId);
});

it("deletes only jobs expired over a week ago that no user has kept", async () => {
  await purgeExpiredJobs(admin);

  const { data, error } = await admin.from("jobs").select("source_job_id").eq("source", source);
  if (error) throw error;
  expect(data.map((j) => j.source_job_id).sort()).toEqual([
    "old-expired-interviewed",
    "old-expired-tracked",
    "old-live",
    "recently-expired",
  ]);
});
