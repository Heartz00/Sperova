import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferSeniority } from "@sperova/shared";
import { fetchJson } from "../lib/http.js";

interface JSearchApplyOption {
  apply_link: string;
  is_direct: boolean;
  publisher?: string;
}

interface JSearchJob {
  job_id: string;
  job_title: string;
  employer_name?: string;
  job_description?: string;
  job_apply_link?: string;
  apply_options?: JSearchApplyOption[];
  job_is_remote?: boolean;
  job_posted_at_datetime_utc?: string;
  job_location?: string;
  job_country?: string;
  job_employment_types?: string[];
  job_min_salary?: number | null;
  job_max_salary?: number | null;
}

interface JSearchResponse {
  status: string;
  data: { jobs: JSearchJob[] };
}

// This free-tier RapidAPI subscription is hard-capped at 200 requests/month
// (not just rate-limited) -- see docs/DECISIONS.md. Daily cadence, 3 queries
// x 2 countries = 6 requests/day * ~30 days ~= 180/month, safely under budget.
const QUERIES = ["software engineer", "sales representative", "customer service"];
const COUNTRIES = ["us", "in"];

const EMPLOYMENT_MAP: Record<string, EmploymentType> = {
  FULLTIME: "full_time",
  PARTTIME: "part_time",
  CONTRACTOR: "contract",
  INTERN: "internship",
  TEMPORARY: "temporary",
};

const COUNTRY_CURRENCY: Record<string, string> = { US: "USD", IN: "INR", GB: "GBP", NG: "NGN" };

function pickApplyUrl(job: JSearchJob): string {
  const direct = job.apply_options?.find((o) => o.is_direct);
  return direct?.apply_link ?? job.apply_options?.[0]?.apply_link ?? job.job_apply_link ?? "";
}

function normalize(job: JSearchJob): NormalizedJob | null {
  const applyUrl = pickApplyUrl(job);
  if (!applyUrl || !job.employer_name) return null;

  const description = job.job_description ?? "";
  const country = job.job_country;
  const employmentType = job.job_employment_types?.[0] ? EMPLOYMENT_MAP[job.job_employment_types[0]] : undefined;
  const hasSalary = Boolean(job.job_min_salary || job.job_max_salary);

  return {
    source: "jsearch",
    sourceJobId: job.job_id,
    companyName: job.employer_name,
    title: job.job_title,
    description,
    location: job.job_location,
    country,
    isRemote: Boolean(job.job_is_remote),
    salaryMin: job.job_min_salary ?? undefined,
    salaryMax: job.job_max_salary ?? undefined,
    salaryCurrency: hasSalary ? (country && COUNTRY_CURRENCY[country]) || undefined : undefined,
    employmentType,
    seniority: inferSeniority(job.job_title, description),
    applyUrl,
    postedAt: job.job_posted_at_datetime_utc,
  };
}

export const jsearchAdapter: JobAdapter = {
  source: "jsearch",
  cadenceHours: 24,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const key = process.env.JSEARCH_RAPIDAPI_KEY;
    const host = process.env.JSEARCH_RAPIDAPI_HOST ?? "jsearch.p.rapidapi.com";

    if (!key) {
      errors.push({ source: "jsearch", message: "JSEARCH_RAPIDAPI_KEY not set" });
      return { source: "jsearch", jobs, errors };
    }

    const headers = { "X-RapidAPI-Key": key, "X-RapidAPI-Host": host };

    for (const country of COUNTRIES) {
      for (const query of QUERIES) {
        try {
          const params = new URLSearchParams({ query, num_pages: "1", country, date_posted: "all" });
          const data = await fetchJson<JSearchResponse>(`https://${host}/search-v2?${params}`, { headers });
          for (const raw of data.data.jobs) {
            const job = normalize(raw);
            if (job) jobs.push(job);
          }
        } catch (err) {
          errors.push({
            source: "jsearch",
            message: `${country}/"${query}": ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }

    return { source: "jsearch", jobs, errors };
  },
};
