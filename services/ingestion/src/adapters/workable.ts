import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority, parseSalaryString } from "@sperova/shared";
import { fetchJson, mapWithConcurrency, stripHtml } from "../lib/http.js";
import companySeeds from "./company-seeds.json";

interface WorkableJob {
  title: string;
  shortcode: string;
  employment_type?: string;
  telecommuting?: boolean;
  url: string;
  application_url?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  description?: string;
}

interface WorkableResponse {
  name: string;
  jobs: WorkableJob[];
}

const EMPLOYMENT_MAP: Record<string, EmploymentType> = {
  "full-time": "full_time",
  "part-time": "part_time",
  contract: "contract",
  internship: "internship",
  temporary: "temporary",
};

function mapEmploymentType(type?: string): EmploymentType | undefined {
  if (!type) return undefined;
  return EMPLOYMENT_MAP[type.trim().toLowerCase()];
}

function normalize(companyName: string, job: WorkableJob): NormalizedJob {
  const description = stripHtml(job.description ?? "");
  const location = [job.city, job.state, job.country].filter(Boolean).join(", ") || undefined;
  const salary = parseSalaryString(description);
  return {
    source: "workable",
    sourceJobId: job.shortcode,
    companyName,
    atsType: "workable",
    title: job.title,
    description,
    location,
    country: job.country,
    isRemote: job.telecommuting === true || inferIsRemote(job.title, location, description),
    salaryMin: salary?.min,
    salaryMax: salary?.max,
    salaryCurrency: salary?.currency,
    employmentType: mapEmploymentType(job.employment_type),
    seniority: inferSeniority(job.title, description),
    applyUrl: job.application_url ?? job.url,
    postedAt: job.published_on ?? job.created_at,
  };
}

export const workableAdapter: JobAdapter = {
  source: "workable",
  cadenceHours: 1,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const accounts: string[] = companySeeds.workable;

    await mapWithConcurrency(accounts, 10, async (account) => {
      try {
        const data = await fetchJson<WorkableResponse>(
          `https://www.workable.com/api/accounts/${account}?details=true`,
          { headers: { "User-Agent": "Mozilla/5.0 (compatible; Sperova/1.0)" } }
        );
        jobs.push(...data.jobs.map((job) => normalize(data.name, job)));
      } catch (err) {
        errors.push({ source: "workable", message: `${account}: ${err instanceof Error ? err.message : String(err)}` });
      }
    });

    return { source: "workable", jobs, errors };
  },
};
