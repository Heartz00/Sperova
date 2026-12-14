import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob, Seniority } from "@sperova/shared";
import { fetchJson, stripHtml } from "../lib/http.js";

/**
 * Jobicy (https://jobicy.com/jobs-rss-feed) -- remote jobs from the last 7
 * days. Its jobGeo field ("Anywhere", "EMEA", "Poland", "USA") goes through
 * the normal eligibility inference.
 *
 * Terms: credit Jobicy as the source with a link (the app shows "Listed on
 * Jobicy"), and apply buttons go to the Jobicy listing url unchanged.
 * Polling: no more than hourly -- this runs every 6h.
 */

interface JobicyJob {
  id: number;
  url: string;
  jobTitle: string;
  companyName: string;
  jobType?: string[];
  jobLevel?: string;
  jobGeo?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  expiryDate?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: string;
}

interface JobicyResponse {
  jobs?: JobicyJob[];
  nextCursor?: string | null;
}

// Tech-adjacent industries, the families Sperova's users target most.
// (Slugs from https://jobicy.com/api/jobs?get=industries; "admin" is DevOps.)
const INDUSTRIES = "engineering,data-science,admin,qa-testing,cybersecurity";
const MAX_PAGES = 10;

const TYPE_MAP: Record<string, EmploymentType> = {
  "full-time": "full_time",
  "part-time": "part_time",
  contract: "contract",
  internship: "internship",
};

const LEVEL_MAP: Record<string, Seniority> = {
  "entry-level": "entry",
  junior: "entry",
  midweight: "mid",
  "mid-level": "mid",
  senior: "senior",
  director: "executive",
};

export function normalizeJobicyJob(job: JobicyJob): NormalizedJob {
  const yearly = job.salaryPeriod === "yearly" && (job.salaryMin != null || job.salaryMax != null);
  const type = job.jobType?.[0]?.toLowerCase();
  return {
    source: "jobicy",
    sourceJobId: String(job.id),
    companyName: job.companyName,
    title: job.jobTitle.trim(),
    description: stripHtml(job.jobDescription ?? job.jobExcerpt ?? ""),
    location: job.jobGeo,
    isRemote: true,
    salaryMin: yearly ? job.salaryMin : undefined,
    salaryMax: yearly ? job.salaryMax : undefined,
    salaryCurrency: yearly ? job.salaryCurrency : undefined,
    employmentType: type ? TYPE_MAP[type] : undefined,
    seniority: job.jobLevel ? LEVEL_MAP[job.jobLevel.toLowerCase()] : undefined,
    applyUrl: job.url,
    postedAt: job.pubDate,
    expiresAt: job.expiryDate,
  };
}

export const jobicyAdapter: JobAdapter = {
  source: "jobicy",
  cadenceHours: 6,
  expiresBySourceDate: true,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];

    let cursor: string | null | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = `https://jobicy.com/api/jobs?count=100&industry=${INDUSTRIES}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      try {
        const data = await fetchJson<JobicyResponse>(url);
        jobs.push(...(data.jobs ?? []).map(normalizeJobicyJob));
        cursor = data.nextCursor;
        if (!cursor) break;
      } catch (err) {
        errors.push({ source: "jobicy", message: err instanceof Error ? err.message : String(err), context: { page } });
        break;
      }
    }

    return { source: "jobicy", jobs, errors };
  },
};
