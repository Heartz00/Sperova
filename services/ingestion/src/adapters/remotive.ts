import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferSeniority, parseSalaryString } from "@sperova/shared";
import { fetchJson, stripHtml } from "../lib/http.js";

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

interface RemotiveResponse {
  jobs: RemotiveJob[];
}

const JOB_TYPE_MAP: Record<string, EmploymentType> = {
  full_time: "full_time",
  part_time: "part_time",
  contract: "contract",
  freelance: "contract",
  internship: "internship",
  temporary: "temporary",
};

function normalize(job: RemotiveJob): NormalizedJob {
  const description = stripHtml(job.description ?? "");
  const salary = parseSalaryString(job.salary);
  return {
    source: "remotive",
    sourceJobId: String(job.id),
    companyName: job.company_name,
    title: job.title,
    description,
    location: job.candidate_required_location,
    // Remotive is a remote-only board by definition -- every listing is remote.
    isRemote: true,
    salaryMin: salary?.min,
    salaryMax: salary?.max,
    salaryCurrency: salary?.currency,
    employmentType: job.job_type ? JOB_TYPE_MAP[job.job_type] : undefined,
    seniority: inferSeniority(job.title, description),
    applyUrl: job.url,
    postedAt: job.publication_date,
  };
}

export const remotiveAdapter: JobAdapter = {
  source: "remotive",
  cadenceHours: 6,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];

    try {
      const data = await fetchJson<RemotiveResponse>("https://remotive.com/api/remote-jobs");
      jobs.push(...data.jobs.map(normalize));
    } catch (err) {
      errors.push({ source: "remotive", message: err instanceof Error ? err.message : String(err) });
    }

    return { source: "remotive", jobs, errors };
  },
};
