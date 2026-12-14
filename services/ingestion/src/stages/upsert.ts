import type { SupabaseClient } from "@supabase/supabase-js";
import { hashDescription, normalizeCompanyName, type JobRow, type NormalizedJob } from "@sperova/shared";

export interface UpsertOutcome {
  inserted: number;
  updated: number;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

// Postgres `integer` maxes out at ~2.1 billion. Adapter salary parsing is
// heuristic and a bad match (e.g. an embedded timestamp mistaken for a
// figure) must never take down the whole upsert batch -- drop just that
// field rather than let one malformed job fail every job in the run.
const MAX_INT4 = 2_147_483_647;
function safeSalary(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) && value > 0 && value <= MAX_INT4 ? value : null;
}

async function resolveCompanyId(
  admin: SupabaseClient,
  companyCache: Map<string, string>,
  job: NormalizedJob
): Promise<string | null> {
  if (!job.companyName) return null;
  const cacheKey = normalizeCompanyName(job.companyName);
  const cached = companyCache.get(cacheKey);
  if (cached) return cached;

  // A shared domain is a stronger identity than a name match -- two "Acme"s
  // can be unrelated companies, but two rows with the same domain are
  // almost certainly the same one.
  if (job.companyDomain) {
    const { data: byDomain } = await admin
      .from("companies")
      .select("id")
      .eq("domain", job.companyDomain)
      .maybeSingle();
    if (byDomain) {
      companyCache.set(cacheKey, byDomain.id);
      return byDomain.id;
    }
  }

  const { data: byName } = await admin
    .from("companies")
    .select("id")
    .ilike("name", job.companyName)
    .maybeSingle();
  if (byName) {
    companyCache.set(cacheKey, byName.id);
    return byName.id;
  }

  const { data: created, error } = await admin
    .from("companies")
    .insert({ name: job.companyName, domain: job.companyDomain ?? null, ats_type: job.atsType ?? null })
    .select("id")
    .single();
  if (error) throw error;

  companyCache.set(cacheKey, created.id);
  return created.id;
}

/**
 * Upserts on (source, source_job_id) -- inserts new jobs, refreshes
 * last_seen_at and content on ones already seen. trust_score/trust_reasons
 * and embedding both come from stages that run before this one.
 */
export async function upsertJobs(admin: SupabaseClient, jobs: NormalizedJob[]): Promise<UpsertOutcome> {
  if (jobs.length === 0) return { inserted: 0, updated: 0 };

  // The fuzzy (company, title, location) dedupe upstream (spec section 4.1
  // step 3) serves a different purpose -- collapsing near-duplicate postings
  // across sources -- and doesn't guarantee uniqueness on the DB's actual
  // constraint key. Two rows sharing (source, source_job_id) within the same
  // upsert call is a hard Postgres error ("ON CONFLICT DO UPDATE command
  // cannot affect row a second time"), observed in production when an
  // aggregator source (Adzuna/JSearch) returned overlapping results across
  // pages. Guard explicitly against that here, independent of the fuzzy pass.
  const seenKeys = new Set<string>();
  const dedupedJobs = jobs.filter((job) => {
    const key = `${job.source}:${job.sourceJobId}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const companyCache = new Map<string, string>();
  const now = new Date().toISOString();

  const rows: Omit<JobRow, "id">[] = [];
  for (const job of dedupedJobs) {
    const companyId = await resolveCompanyId(admin, companyCache, job);
    rows.push({
      source: job.source,
      source_job_id: job.sourceJobId,
      company_id: companyId,
      title: job.title,
      description: job.description,
      description_hash: await hashDescription(job.description),
      location: job.location ?? null,
      country: job.country ?? null,
      is_remote: job.isRemote,
      salary_min: safeSalary(job.salaryMin),
      salary_max: safeSalary(job.salaryMax),
      salary_currency: job.salaryCurrency ?? null,
      employment_type: job.employmentType ?? null,
      seniority: job.seniority ?? null,
      apply_url: job.applyUrl,
      posted_at: job.postedAt ?? null,
      expires_at: job.expiresAt ?? null,
      last_seen_at: now,
      status: "live",
      trust_score: job.trustScore ?? null,
      trust_reasons: job.trustReasons ?? [],
      embedding: job.embedding ?? null,
      category: job.category ?? null,
      remote_scope: job.remoteEligibility?.scope ?? null,
      remote_countries: job.remoteEligibility?.countries ?? [],
      eligibility_evidence: job.remoteEligibility?.evidence ?? null,
    });
  }

  // Used only to report new-vs-updated counts in the run summary (spec
  // section 9); a false positive/negative here can't corrupt data, since
  // the actual upsert relies on the DB's own (source, source_job_id)
  // unique constraint, not this set.
  const existingKeys = new Set<string>();
  for (const idChunk of chunk(rows.map((r) => r.source_job_id), 300)) {
    const { data: existing } = await admin.from("jobs").select("source, source_job_id").in("source_job_id", idChunk);
    for (const row of existing ?? []) existingKeys.add(`${row.source}:${row.source_job_id}`);
  }

  for (const rowChunk of chunk(rows, 300)) {
    const { error } = await admin.from("jobs").upsert(rowChunk, { onConflict: "source,source_job_id" });
    if (error) throw error;
  }

  const inserted = rows.filter((r) => !existingKeys.has(`${r.source}:${r.source_job_id}`)).length;
  return { inserted, updated: rows.length - inserted };
}
