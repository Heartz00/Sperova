import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL!;
const ANON_KEY = process.env.SUPABASE_ANON_KEY!;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
  throw new Error(
    "SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY must be set (see supabase/.env)"
  );
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const runId = Date.now();

const userA = { email: `rls-test-a-${runId}@sperova-test.dev`, password: "Rls-Test-Password-1!" };
const userB = { email: `rls-test-b-${runId}@sperova-test.dev`, password: "Rls-Test-Password-2!" };

let userAId: string;
let userBId: string;
let clientA: SupabaseClient;
let clientB: SupabaseClient;

let profileA_userId: string;
let resumeAId: string;
let resumeBId: string;
let jobId: string;
let companyId: string;
let matchAId: string;
let matchBId: string;
let applicationAId: string;
let applicationBId: string;
let interviewAId: string;
let scamCheckAId: string;

async function signIn(email: string, password: string) {
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

beforeAll(async () => {
  // Create two confirmed users directly via the admin API (bypasses email
  // confirmation) so we can sign in immediately below.
  const { data: createdA, error: errA } = await admin.auth.admin.createUser({
    email: userA.email,
    password: userA.password,
    email_confirm: true,
  });
  if (errA) throw errA;
  userAId = createdA.user!.id;

  const { data: createdB, error: errB } = await admin.auth.admin.createUser({
    email: userB.email,
    password: userB.password,
    email_confirm: true,
  });
  if (errB) throw errB;
  userBId = createdB.user!.id;

  // The on_auth_user_created trigger provisions public.users; give it a beat.
  await new Promise((r) => setTimeout(r, 500));

  // Seed one row per user in every user-owned table, plus one shared job/company,
  // all via the service-role client (bypasses RLS -- this is trusted setup, not
  // what's under test).
  const { data: profileA, error: profErrA } = await admin
    .from("profiles")
    .insert({ user_id: userAId, headline: "RLS test A", target_roles: ["engineer"] })
    .select()
    .single();
  if (profErrA) throw profErrA;
  profileA_userId = profileA.user_id;

  const { error: profErrB } = await admin
    .from("profiles")
    .insert({ user_id: userBId, headline: "RLS test B", target_roles: ["designer"] });
  if (profErrB) throw profErrB;

  const { data: resumeA, error: resErrA } = await admin
    .from("resumes")
    .insert({ user_id: userAId, version_name: "Primary", storage_path: "a/resume.pdf", mime: "application/pdf" })
    .select()
    .single();
  if (resErrA) throw resErrA;
  resumeAId = resumeA.id;

  const { data: resumeB, error: resErrB } = await admin
    .from("resumes")
    .insert({ user_id: userBId, version_name: "Primary", storage_path: "b/resume.pdf", mime: "application/pdf" })
    .select()
    .single();
  if (resErrB) throw resErrB;
  resumeBId = resumeB.id;

  const { data: company, error: companyErr } = await admin
    .from("companies")
    .insert({ name: `RLS Test Co ${runId}`, domain: "rls-test.example.com" })
    .select()
    .single();
  if (companyErr) throw companyErr;
  companyId = company.id;

  const { data: job, error: jobErr } = await admin
    .from("jobs")
    .insert({
      source: "rls-test",
      source_job_id: `rls-test-${runId}`,
      company_id: companyId,
      title: "RLS Test Role",
      description: "Test job for RLS verification.",
      description_hash: `hash-${runId}`,
      apply_url: "https://rls-test.example.com/apply",
      status: "live",
    })
    .select()
    .single();
  if (jobErr) throw jobErr;
  jobId = job.id;

  const { data: matchA, error: matchErrA } = await admin
    .from("matches")
    .insert({ user_id: userAId, job_id: jobId, match_score: 80 })
    .select()
    .single();
  if (matchErrA) throw matchErrA;
  matchAId = matchA.id;

  const { data: matchB, error: matchErrB } = await admin
    .from("matches")
    .insert({ user_id: userBId, job_id: jobId, match_score: 60 })
    .select()
    .single();
  if (matchErrB) throw matchErrB;
  matchBId = matchB.id;

  const { data: appA, error: appErrA } = await admin
    .from("applications")
    .insert({ user_id: userAId, job_id: jobId, resume_id: resumeAId, status: "saved" })
    .select()
    .single();
  if (appErrA) throw appErrA;
  applicationAId = appA.id;

  const { data: appB, error: appErrB } = await admin
    .from("applications")
    .insert({ user_id: userBId, job_id: jobId, resume_id: resumeBId, status: "saved" })
    .select()
    .single();
  if (appErrB) throw appErrB;
  applicationBId = appB.id;

  const { data: interviewA, error: interviewErrA } = await admin
    .from("interview_sessions")
    .insert({ user_id: userAId, job_id: jobId, questions: ["Tell me about yourself"] })
    .select()
    .single();
  if (interviewErrA) throw interviewErrA;
  interviewAId = interviewA.id;

  const { data: scamA, error: scamErrA } = await admin
    .from("scam_checks")
    .insert({ user_id: userAId, input_text: "Pay $50 upfront for onboarding kit" })
    .select()
    .single();
  if (scamErrA) throw scamErrA;
  scamCheckAId = scamA.id;

  await admin.from("notifications_log").insert({ user_id: userAId, kind: "daily_brief", payload: {} });

  clientA = await signIn(userA.email, userA.password);
  clientB = await signIn(userB.email, userB.password);
});

afterAll(async () => {
  // Deleting the auth users cascades (on delete cascade) through public.users to
  // every owned row: profiles, resumes, resume_reviews, matches, applications,
  // interview_sessions, notifications_log, scam_checks.
  if (userAId) await admin.auth.admin.deleteUser(userAId);
  if (userBId) await admin.auth.admin.deleteUser(userBId);
  if (jobId) await admin.from("jobs").delete().eq("id", jobId);
  if (companyId) await admin.from("companies").delete().eq("id", companyId);
});

describe("RLS: users can read their own rows", () => {
  it("profiles", async () => {
    const { data, error } = await clientA.from("profiles").select().eq("user_id", userAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0].user_id).toBe(profileA_userId);
  });

  it("resumes", async () => {
    const { data, error } = await clientA.from("resumes").select().eq("id", resumeAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("matches", async () => {
    const { data, error } = await clientA.from("matches").select().eq("id", matchAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("applications", async () => {
    const { data, error } = await clientA.from("applications").select().eq("id", applicationAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("interview_sessions", async () => {
    const { data, error } = await clientA.from("interview_sessions").select().eq("id", interviewAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("scam_checks", async () => {
    const { data, error } = await clientA.from("scam_checks").select().eq("id", scamCheckAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("own row in public.users", async () => {
    const { data, error } = await clientA.from("users").select().eq("id", userAId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });
});

describe("RLS: a user cannot read another user's rows", () => {
  it("profiles", async () => {
    const { data, error } = await clientA.from("profiles").select().eq("user_id", userBId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("resumes", async () => {
    const { data, error } = await clientA.from("resumes").select().eq("id", resumeBId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("matches", async () => {
    const { data, error } = await clientA.from("matches").select().eq("id", matchBId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("applications", async () => {
    const { data, error } = await clientA.from("applications").select().eq("id", applicationBId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("unfiltered select only ever returns the caller's own rows", async () => {
    const { data, error } = await clientA.from("applications").select();
    expect(error).toBeNull();
    expect(data!.every((row) => row.user_id === userAId)).toBe(true);
    expect(data!.some((row) => row.id === applicationBId)).toBe(false);
  });

  it("public.users row", async () => {
    const { data, error } = await clientA.from("users").select().eq("id", userBId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});

describe("RLS: a user cannot write another user's rows", () => {
  it("update on another user's application is a no-op", async () => {
    const { data, error } = await clientA
      .from("applications")
      .update({ status: "applied" })
      .eq("id", applicationBId)
      .select();
    expect(error).toBeNull();
    expect(data).toEqual([]);

    const { data: check } = await admin.from("applications").select("status").eq("id", applicationBId).single();
    expect(check!.status).toBe("saved");
  });

  it("delete on another user's resume is a no-op", async () => {
    const { data, error } = await clientA.from("resumes").delete().eq("id", resumeBId).select();
    expect(error).toBeNull();
    expect(data).toEqual([]);

    const { data: check } = await admin.from("resumes").select("id").eq("id", resumeBId).single();
    expect(check).not.toBeNull();
  });

  it("cannot insert a profile for another user_id", async () => {
    const { error } = await clientA.from("profiles").insert({ user_id: userBId, headline: "hijacked" });
    expect(error).not.toBeNull();
  });
});

describe("RLS: reference tables are shared read, service-role write only", () => {
  it("any authenticated user can read jobs", async () => {
    const { data, error } = await clientB.from("jobs").select().eq("id", jobId);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("a regular authenticated user cannot insert into jobs", async () => {
    const { error } = await clientA.from("jobs").insert({
      source: "rls-test",
      source_job_id: `blocked-${runId}`,
      title: "Should be blocked",
      description: "x",
      description_hash: `blocked-${runId}`,
      apply_url: "https://example.com",
    });
    expect(error).not.toBeNull();
  });

  it("a regular authenticated user cannot read another user's notifications_log, and cannot insert into it", async () => {
    const { data: crossRead, error: readErr } = await clientB.from("notifications_log").select();
    expect(readErr).toBeNull();
    expect(crossRead!.every((row) => row.user_id === userBId)).toBe(true);

    const { error: insertErr } = await clientA
      .from("notifications_log")
      .insert({ user_id: userAId, kind: "spoofed", payload: {} });
    expect(insertErr).not.toBeNull();
  });
});
