import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority, parseSalaryString } from "@sperova/shared";
import { fetchJson, humanizeToken, mapWithConcurrency } from "../lib/http.js";
import companySeeds from "./company-seeds.json";

interface LeverPosting {
  id: string;
  text: string;
  categories?: { commitment?: string; location?: string; team?: string };
  country?: string;
  workplaceType?: string;
  descriptionPlain?: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt: number;
}

const COMMITMENT_MAP: Record<string, EmploymentType> = {
  "full-time": "full_time",
  "part-time": "part_time",
  contract: "contract",
  internship: "internship",
  temporary: "temporary",
};

function mapCommitment(commitment?: string): EmploymentType | undefined {
  if (!commitment) return undefined;
  return COMMITMENT_MAP[commitment.trim().toLowerCase()];
}

function normalize(token: string, job: LeverPosting): NormalizedJob {
  const description = job.descriptionPlain ?? "";
  const location = job.categories?.location;
  const salary = parseSalaryString(description);
  return {
    source: "lever",
    sourceJobId: job.id,
    companyName: humanizeToken(token),
    atsType: "lever",
    title: job.text,
    description,
    location,
    country: job.country,
    isRemote: job.workplaceType === "remote" || inferIsRemote(job.text, location, description),
    salaryMin: salary?.min,
    salaryMax: salary?.max,
    salaryCurrency: salary?.currency,
    employmentType: mapCommitment(job.categories?.commitment),
    seniority: inferSeniority(job.text, description),
    applyUrl: job.applyUrl ?? job.hostedUrl,
    postedAt: new Date(job.createdAt).toISOString(),
  };
}

export const leverAdapter: JobAdapter = {
  source: "lever",
  cadenceHours: 1,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const tokens: string[] = companySeeds.lever;

    await mapWithConcurrency(tokens, 10, async (token) => {
      try {
        const postings = await fetchJson<LeverPosting[]>(`https://api.lever.co/v0/postings/${token}?mode=json`);
        jobs.push(...postings.map((job) => normalize(token, job)));
      } catch (err) {
        errors.push({ source: "lever", message: `${token}: ${err instanceof Error ? err.message : String(err)}` });
      }
    });

    return { source: "lever", jobs, errors };
  },
};
