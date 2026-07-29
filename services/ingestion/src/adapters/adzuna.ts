import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority } from "@sperova/shared";
import { fetchJson } from "../lib/http.js";

interface AdzunaJob {
  id: string;
  title: string;
  description?: string;
  redirect_url: string;
  created?: string;
  salary_min?: number;
  salary_max?: number;
  contract_type?: string; // "permanent" | "contract"
  contract_time?: string; // "full_time" | "part_time"
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
}

interface AdzunaResponse {
  results: AdzunaJob[];
}

// Adzuna doesn't support Nigeria; India and the US are both spec target
// markets and both supported. See https://developer.adzuna.com/docs/search
// for the full supported-country list.
const COUNTRIES: Record<string, string> = { us: "USD", in: "INR" };
const PAGES_PER_COUNTRY_PER_RUN = 3; // budget: free tier is ~250 calls/day
const RESULTS_PER_PAGE = 50;

function mapEmploymentType(job: AdzunaJob): EmploymentType | undefined {
  if (job.contract_type === "contract") return "contract";
  if (job.contract_time === "full_time") return "full_time";
  if (job.contract_time === "part_time") return "part_time";
  return undefined;
}

function normalize(countryCode: string, currency: string, job: AdzunaJob): NormalizedJob {
  const description = job.description ?? "";
  const location = job.location?.display_name;
  const country = job.location?.area?.[0] ?? countryCode.toUpperCase();
  return {
    source: "adzuna",
    sourceJobId: job.id,
    companyName: job.company?.display_name ?? "Unknown company",
    title: job.title,
    description,
    location,
    country,
    isRemote: inferIsRemote(job.title, location, description),
    salaryMin: job.salary_min ? Math.round(job.salary_min) : undefined,
    salaryMax: job.salary_max ? Math.round(job.salary_max) : undefined,
    salaryCurrency: job.salary_min || job.salary_max ? currency : undefined,
    employmentType: mapEmploymentType(job),
    seniority: inferSeniority(job.title, description),
    applyUrl: job.redirect_url,
    postedAt: job.created,
  };
}

export const adzunaAdapter: JobAdapter = {
  source: "adzuna",
  cadenceHours: 6,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;

    if (!appId || !appKey) {
      errors.push({ source: "adzuna", message: "ADZUNA_APP_ID / ADZUNA_APP_KEY not set" });
      return { source: "adzuna", jobs, errors };
    }

    for (const [countryCode, currency] of Object.entries(COUNTRIES)) {
      for (let page = 1; page <= PAGES_PER_COUNTRY_PER_RUN; page++) {
        try {
          const params = new URLSearchParams({
            app_id: appId,
            app_key: appKey,
            results_per_page: String(RESULTS_PER_PAGE),
          });
          const data = await fetchJson<AdzunaResponse>(
            `https://api.adzuna.com/v1/api/jobs/${countryCode}/search/${page}?${params}`
          );
          if (data.results.length === 0) break; // ran out of pages
          jobs.push(...data.results.map((job) => normalize(countryCode, currency, job)));
        } catch (err) {
          errors.push({
            source: "adzuna",
            message: `${countryCode} page ${page}: ${err instanceof Error ? err.message : String(err)}`,
          });
          break;
        }
      }
    }

    return { source: "adzuna", jobs, errors };
  },
};
