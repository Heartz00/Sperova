import type { AdapterError, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority, parseSalaryString } from "@sperova/shared";
import { fetchJson, mapWithConcurrency, stripHtml } from "../lib/http.js";
import companySeeds from "./company-seeds.json";

interface GreenhouseJob {
  id: number;
  title: string;
  company_name?: string;
  absolute_url: string;
  location?: { name?: string };
  content?: string;
  updated_at?: string;
  first_published?: string;
}

interface GreenhouseResponse {
  jobs: GreenhouseJob[];
}

function normalize(token: string, job: GreenhouseJob): NormalizedJob {
  const description = stripHtml(job.content ?? "");
  const location = job.location?.name;
  const salary = parseSalaryString(description);
  return {
    source: "greenhouse",
    sourceJobId: String(job.id),
    companyName: job.company_name ?? token,
    atsType: "greenhouse",
    title: job.title,
    description,
    location,
    isRemote: inferIsRemote(job.title, location, description),
    salaryMin: salary?.min,
    salaryMax: salary?.max,
    salaryCurrency: salary?.currency,
    seniority: inferSeniority(job.title, description),
    applyUrl: job.absolute_url,
    postedAt: job.first_published ?? job.updated_at,
  };
}

export const greenhouseAdapter: JobAdapter = {
  source: "greenhouse",
  cadenceHours: 1,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const tokens: string[] = companySeeds.greenhouse;

    await mapWithConcurrency(tokens, 10, async (token) => {
      try {
        const data = await fetchJson<GreenhouseResponse>(
          `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`
        );
        jobs.push(...data.jobs.map((job) => normalize(token, job)));
      } catch (err) {
        errors.push({
          source: "greenhouse",
          message: `${token}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    });

    return { source: "greenhouse", jobs, errors };
  },
};
