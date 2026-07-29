import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority, parseSalaryString } from "@sperova/shared";
import { fetchJson, humanizeToken, mapWithConcurrency, stripHtml } from "../lib/http.js";
import companySeeds from "./company-seeds.json";

interface AshbyJob {
  id: string;
  title: string;
  employmentType?: string;
  location?: string;
  publishedAt?: string;
  isRemote?: boolean | null;
  workplaceType?: string | null;
  address?: { postalAddress?: { addressCountry?: string } };
  jobUrl: string;
  applyUrl?: string;
  descriptionHtml?: string;
}

interface AshbyResponse {
  jobs: AshbyJob[];
}

const EMPLOYMENT_MAP: Record<string, EmploymentType> = {
  fulltime: "full_time",
  parttime: "part_time",
  contract: "contract",
  intern: "internship",
  internship: "internship",
  temporary: "temporary",
};

function mapEmploymentType(type?: string): EmploymentType | undefined {
  if (!type) return undefined;
  return EMPLOYMENT_MAP[type.trim().toLowerCase()];
}

function normalize(token: string, job: AshbyJob): NormalizedJob {
  const description = stripHtml(job.descriptionHtml ?? "");
  const location = job.location;
  const salary = parseSalaryString(description);
  const country = job.address?.postalAddress?.addressCountry;
  return {
    source: "ashby",
    sourceJobId: job.id,
    companyName: humanizeToken(token),
    atsType: "ashby",
    title: job.title,
    description,
    location,
    country,
    isRemote: job.isRemote === true || job.workplaceType === "Remote" || inferIsRemote(job.title, location, description),
    salaryMin: salary?.min,
    salaryMax: salary?.max,
    salaryCurrency: salary?.currency,
    employmentType: mapEmploymentType(job.employmentType),
    seniority: inferSeniority(job.title, description),
    applyUrl: job.applyUrl ?? job.jobUrl,
    postedAt: job.publishedAt,
  };
}

export const ashbyAdapter: JobAdapter = {
  source: "ashby",
  cadenceHours: 1,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const tokens: string[] = companySeeds.ashby;

    await mapWithConcurrency(tokens, 10, async (token) => {
      try {
        const data = await fetchJson<AshbyResponse>(`https://api.ashbyhq.com/posting-api/job-board/${token}`);
        jobs.push(...data.jobs.map((job) => normalize(token, job)));
      } catch (err) {
        errors.push({ source: "ashby", message: `${token}: ${err instanceof Error ? err.message : String(err)}` });
      }
    });

    return { source: "ashby", jobs, errors };
  },
};
