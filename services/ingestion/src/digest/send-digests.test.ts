// End-to-end against the live Supabase project (like pipeline.test.ts): a
// throwaway user, profile, job and device token; Expo is faked. Every run is
// scoped with onlyUserIds so real users' digests are never touched.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "../supabase-client.js";
import { sendDueDigests, DIGEST_CHANNEL_ID } from "./send-digests.js";
import type { PushMessage } from "./expo-push.js";

const admin = createAdminClient();
const runId = Date.now();
const email = `digest-test-${runId}@sperova-test.dev`;
const password = "Digest-Test-Password-1!";
const token = `ExponentPushToken[digest-test-${runId}]`;
const source = `digest-test-${runId}`;

// A direction no real job embedding will sit closer to than this job's own.
const embedding = `[${Array.from({ length: 384 }, (_, i) => (i % 7 === 0 ? 0.3 : i % 5 === 0 ? -0.2 : 0.01)).join(",")}]`;

// Kiritimati is UTC+14 with no DST, so its 8-11am digest window is 18:00-21:00
// UTC. Use the real time if it's inside that window, else the next 18:30 UTC
// (at most ~21.5h ahead), so that (a) "since" (24h earlier) precedes the
// job's real first_seen_at and (b) the real created_at of the digest row
// falls inside the receipt check's 15min-24h window 20 minutes later.
function kiritimatiMorning(): Date {
  const now = new Date();
  if (now.getUTCHours() >= 18 && now.getUTCHours() < 21) return now;
  const t = new Date(now);
  t.setUTCHours(18, 30, 0, 0);
  if (t.getTime() <= now.getTime()) t.setUTCDate(t.getUTCDate() + 1);
  return t;
}

let userId: string;
let jobId: string;
const sent: PushMessage[] = [];

const fakeFetch = (async (url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body));
  if (url.endsWith("/push/send")) {
    sent.push(...(body as PushMessage[]));
    return new Response(JSON.stringify({ data: (body as PushMessage[]).map((m) => ({ status: "ok", id: `ticket-${m.to}` })) }));
  }
  // getReceipts: the device has since uninstalled the app.
  const ids = (body as { ids: string[] }).ids;
  return new Response(
    JSON.stringify({
      data: Object.fromEntries(ids.map((id) => [id, { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } }])),
    }),
  );
}) as typeof fetch;

beforeAll(async () => {
  const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  userId = created.user!.id;

  const { error: userErr } = await admin
    .from("users")
    .update({ timezone: "Pacific/Kiritimati", digest_hour: 8, digest_enabled: true })
    .eq("id", userId);
  if (userErr) throw userErr;

  const { error: profileErr } = await admin
    .from("profiles")
    .insert({ user_id: userId, country: "Nigeria", embedding });
  if (profileErr) throw profileErr;

  const { data: job, error: jobErr } = await admin
    .from("jobs")
    .insert({
      source,
      source_job_id: "1",
      title: "Digest Test Data Engineer",
      description: "Test job for the daily digest.",
      description_hash: `digest-test-${runId}`,
      is_remote: true,
      apply_url: "https://digest-test.example.com/apply",
      posted_at: new Date().toISOString(),
      trust_score: 85,
      category: "data",
      remote_scope: "worldwide",
      remote_countries: [],
      embedding,
    })
    .select("id")
    .single();
  if (jobErr) throw jobErr;
  jobId = job.id;
});

afterAll(async () => {
  if (jobId) await admin.from("jobs").delete().eq("id", jobId);
  // Cascades to users, profiles, push_tokens, daily_digests, notifications_log.
  if (userId) await admin.auth.admin.deleteUser(userId);
});

describe("register_push_token", () => {
  it("accepts only Expo tokens, for the signed-in user", async () => {
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
    if (signInErr) throw signInErr;

    const bad = await client.rpc("register_push_token", { p_token: "not-a-token", p_platform: "android" });
    expect(bad.error?.message).toMatch(/not an Expo push token/);

    const ok = await client.rpc("register_push_token", { p_token: token, p_platform: "android" });
    expect(ok.error).toBeNull();
    const { data: mine } = await client.from("push_tokens").select("token, user_id");
    expect(mine).toEqual([{ token, user_id: userId }]);

    // Service-role-only function is closed to users.
    const due = await client.rpc("users_due_for_digest", {});
    expect(due.error).not.toBeNull();
  });
});

describe("sendDueDigests", () => {
  const morning = kiritimatiMorning();
  const push = { fetchImpl: fakeFetch, sleep: async () => {} };

  it("builds, stores and pushes the morning digest", async () => {
    const result = await sendDueDigests(admin, { now: morning, push, onlyUserIds: [userId] });
    expect(result).toMatchObject({ due: 1, sent: 1, failed: 0 });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: token,
      title: expect.stringMatching(/verified open to you$/),
      body: expect.stringContaining("Digest Test Data Engineer"),
      channelId: DIGEST_CHANNEL_ID,
      data: { url: "/digest" },
    });

    const { data: digest } = await admin
      .from("daily_digests")
      .select("digest_date, push_status, push_tickets, summary")
      .eq("user_id", userId)
      .single();
    expect(digest!.push_status).toBe("sent");
    expect(digest!.push_tickets).toEqual([{ id: `ticket-${token}`, token }]);
    expect(digest!.summary.top[0]).toMatchObject({ job_id: jobId, verified: true });
    // Local date in Kiritimati is a day ahead of UTC at 18:30.
    const localDate = new Date(morning.getTime() + 14 * 3600 * 1000).toISOString().slice(0, 10);
    expect(digest!.digest_date).toBe(localDate);

    const { data: logged } = await admin.from("notifications_log").select("kind").eq("user_id", userId);
    expect(logged).toEqual([{ kind: "daily_digest" }]);
  });

  it("doesn't send twice on the same day, and later forgets devices Expo reports gone", async () => {
    const result = await sendDueDigests(admin, { now: new Date(morning.getTime() + 20 * 60 * 1000), push, onlyUserIds: [userId] });
    expect(result).toMatchObject({ due: 0, sent: 0, receiptsChecked: 1, receiptErrors: 1, tokensRemoved: 1 });
    expect(sent).toHaveLength(1);
    const { data: tokens } = await admin.from("push_tokens").select("token").eq("user_id", userId);
    expect(tokens).toEqual([]);
  });
});
