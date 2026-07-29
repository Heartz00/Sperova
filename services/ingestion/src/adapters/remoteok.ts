import type { AdapterError, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferSeniority } from "@sperova/shared";
import { fetchJson, stripHtml } from "../lib/http.js";

interface RemoteOkJob {
  id?: string;
  epoch?: number;
  date?: string;
  company?: string;
  position?: string;
  description?: string;
  location?: string;
  apply_url?: string;
  url?: string;
  salary_min?: number;
  salary_max?: number;
}

function normalize(job: RemoteOkJob): NormalizedJob | null {
  if (!job.id || !job.position || !job.company) return null;
  const description = stripHtml(job.description ?? "");
  const hasSalary = (job.salary_min ?? 0) > 0 || (job.salary_max ?? 0) > 0;
  return {
    source: "remoteok",
    sourceJobId: job.id,
    companyName: job.company,
    title: job.position,
    description,
    location: job.location || undefined,
    // RemoteOK is a remote-only board by definition -- every listing is remote.
    isRemote: true,
    salaryMin: hasSalary && job.salary_min ? job.salary_min : undefined,
    salaryMax: hasSalary && job.salary_max ? job.salary_max : undefined,
    salaryCurrency: hasSalary ? "USD" : undefined,
    seniority: inferSeniority(job.position, description),
    applyUrl: job.apply_url || job.url || "",
    postedAt: job.date,
  };
}

export const remoteokAdapter: JobAdapter = {
  source: "remoteok",
  cadenceHours: 6,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];

    try {
      // First element of the response is always a legal notice, not a job.
      const data = await fetchJson<RemoteOkJob[]>("https://remoteok.com/api", {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Sperova/1.0)" },
      });
      for (const raw of data) {
        const job = normalize(raw);
        if (job && job.applyUrl) jobs.push(job);
      }
    } catch (err) {
      errors.push({ source: "remoteok", message: err instanceof Error ? err.message : String(err) });
    }

    return { source: "remoteok", jobs, errors };
  },
};
