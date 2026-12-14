import type { AdapterError, EmploymentType, JobAdapter, NormalizedJob, RemoteEligibility, Seniority } from "@sperova/shared";
import { COUNTRIES, countryInTimezones, findCountries } from "@sperova/shared";
import { fetchJson, stripHtml } from "../lib/http.js";

/**
 * Himalayas (https://himalayas.app/api) -- a remote-only board whose every
 * job carries an explicit list of countries that can apply
 * (locationRestrictions, empty = worldwide) plus allowed UTC offsets. That
 * is exactly the "can someone in Nigeria apply?" evidence the pipeline
 * otherwise has to infer, so this adapter sets remoteEligibility itself.
 *
 * API terms (himalayas.app/terms#api), all honoured here and in the app:
 * apply buttons use applicationLink unchanged; the app shows Himalayas as
 * the source; jobs are shown only in Sperova (never re-syndicated); jobs
 * are removed once they expire (expiresAt + expiresBySourceDate).
 */

interface HimalayasJob {
  title: string;
  excerpt?: string;
  companyName: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string;
  seniority?: string[];
  currency?: string | null;
  locationRestrictions?: string[];
  timezoneRestrictions?: number[];
  description?: string;
  pubDate?: number;
  expiryDate?: number;
  applicationLink: string;
  guid: string;
}

interface HimalayasSearchResponse {
  jobs?: HimalayasJob[];
}

// The markets Sperova serves outside the US, where "remote" most often
// doesn't mean "open to you". A country search includes worldwide roles.
const SEARCH_COUNTRIES = ["NG", "IN"];
// Search pages hold up to ~20 jobs; sorted by recency, this covers well
// over the last two weeks of postings for each country.
const MAX_PAGES_PER_COUNTRY = 20;
// No API key: stay far under the keyed limit of 60 requests/minute.
const REQUEST_GAP_MS = 1100;

const EMPLOYMENT_MAP: Record<string, EmploymentType> = {
  "full time": "full_time",
  "part time": "part_time",
  contractor: "contract",
  temporary: "temporary",
  intern: "internship",
};

const SENIORITY_MAP: Record<string, Seniority> = {
  "entry-level": "entry",
  "mid-level": "mid",
  senior: "senior",
  manager: "lead",
  director: "executive",
  executive: "executive",
};

function listNames(names: string[]): string {
  return names.length <= 4 ? names.join(", ") : `${names.slice(0, 4).join(", ")} and ${names.length - 4} more countries`;
}

export function himalayasEligibility(job: Pick<HimalayasJob, "locationRestrictions" | "timezoneRestrictions">): RemoteEligibility {
  const names = job.locationRestrictions ?? [];
  const offsets = job.timezoneRestrictions ?? [];

  let codes: string[];
  if (names.length === 0) {
    codes = offsets.length === 0 ? [] : COUNTRIES.map((c) => c.code);
  } else {
    codes = [...new Set(names.flatMap((n) => findCountries(n).map((c) => c.code)))];
  }
  if (offsets.length > 0) codes = codes.filter((c) => countryInTimezones(c, offsets));

  if (names.length === 0 && offsets.length === 0) {
    return { scope: "worldwide", countries: [], labels: [], evidence: "Open worldwide, per Himalayas" };
  }
  const evidence =
    names.length > 0
      ? `Himalayas lists these countries as eligible: ${listNames(names)}`
      : `Worldwide within UTC${offsets.length ? ` ${Math.min(...offsets)} to ${Math.max(...offsets)}` : ""}, per Himalayas`;
  return { scope: "restricted", countries: codes.sort(), labels: names.length > 0 ? names : ["listed time zones"], evidence };
}

export function normalizeHimalayasJob(job: HimalayasJob): NormalizedJob {
  const annual = job.salaryPeriod === "annual" && (job.minSalary != null || job.maxSalary != null);
  const names = job.locationRestrictions ?? [];
  return {
    source: "himalayas",
    sourceJobId: job.guid,
    companyName: job.companyName,
    title: job.title.trim(),
    description: stripHtml(job.description ?? job.excerpt ?? ""),
    location: names.length === 0 ? "Worldwide" : names.length <= 5 ? names.join(", ") : `${names.length} countries`,
    isRemote: true,
    // Hourly/monthly figures can't be stored without a period column, and
    // annualising them would invent precision -- keep annual only.
    salaryMin: annual ? (job.minSalary ?? undefined) : undefined,
    salaryMax: annual ? (job.maxSalary ?? undefined) : undefined,
    salaryCurrency: annual ? (job.currency ?? undefined) : undefined,
    employmentType: job.employmentType ? EMPLOYMENT_MAP[job.employmentType.toLowerCase()] : undefined,
    seniority: job.seniority?.[0] ? SENIORITY_MAP[job.seniority[0].toLowerCase()] : undefined,
    applyUrl: job.applicationLink,
    postedAt: job.pubDate ? new Date(job.pubDate * 1000).toISOString() : undefined,
    expiresAt: job.expiryDate ? new Date(job.expiryDate * 1000).toISOString() : undefined,
    remoteEligibility: himalayasEligibility(job),
  };
}

export const himalayasAdapter: JobAdapter = {
  source: "himalayas",
  cadenceHours: 6,
  expiresBySourceDate: true,
  async run() {
    const byGuid = new Map<string, NormalizedJob>();
    const errors: AdapterError[] = [];

    for (const country of SEARCH_COUNTRIES) {
      for (let page = 1; page <= MAX_PAGES_PER_COUNTRY; page++) {
        const url = `https://himalayas.app/jobs/api/search?country=${country}&sort=recent&ai_training=hide&page=${page}`;
        try {
          const data = await fetchJson<HimalayasSearchResponse>(url);
          const jobs = data.jobs ?? [];
          if (jobs.length === 0) break;
          for (const job of jobs) byGuid.set(job.guid, normalizeHimalayasJob(job));
        } catch (err) {
          errors.push({ source: "himalayas", message: err instanceof Error ? err.message : String(err), context: { country, page } });
          break;
        }
        await new Promise((r) => setTimeout(r, REQUEST_GAP_MS));
      }
    }

    return { source: "himalayas", jobs: [...byGuid.values()], errors };
  },
};
