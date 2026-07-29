import type { AdapterError, JobAdapter, NormalizedJob } from "@sperova/shared";
import { fetchJson } from "../lib/http.js";

interface UsaJobsRemuneration {
  MinimumRange?: string;
  MaximumRange?: string;
  RateIntervalCode?: string; // "PA" = per year, "PH" = per hour, etc.
}

interface UsaJobsDescriptor {
  PositionTitle: string;
  PositionURI: string;
  ApplyURI?: string[];
  PositionLocationDisplay?: string;
  PositionLocation?: { CountryCode?: string }[];
  OrganizationName?: string;
  QualificationSummary?: string;
  PositionRemuneration?: UsaJobsRemuneration[];
  PositionStartDate?: string;
  PublicationStartDate?: string;
  UserArea?: {
    Details?: {
      JobSummary?: string;
      RemoteIndicator?: boolean;
      TeleworkEligible?: boolean;
    };
  };
}

interface UsaJobsItem {
  MatchedObjectId: string;
  MatchedObjectDescriptor: UsaJobsDescriptor;
}

interface UsaJobsResponse {
  SearchResult: { SearchResultItems: UsaJobsItem[]; SearchResultCountAll: number };
}

const RESULTS_PER_PAGE = 500; // USAJobs' documented max
const PAGES_PER_RUN = 3;

function normalize(item: UsaJobsItem): NormalizedJob {
  const d = item.MatchedObjectDescriptor;
  const description = [d.UserArea?.Details?.JobSummary, d.QualificationSummary].filter(Boolean).join("\n\n");
  const remuneration = d.PositionRemuneration?.[0];
  const salaryMin = remuneration?.MinimumRange ? Math.round(Number(remuneration.MinimumRange)) : undefined;
  const salaryMax = remuneration?.MaximumRange ? Math.round(Number(remuneration.MaximumRange)) : undefined;
  const isRemote = Boolean(d.UserArea?.Details?.RemoteIndicator || d.UserArea?.Details?.TeleworkEligible);

  return {
    source: "usajobs",
    sourceJobId: item.MatchedObjectId,
    companyName: d.OrganizationName ?? "U.S. Government",
    title: d.PositionTitle,
    description,
    location: d.PositionLocationDisplay,
    // USAJobs only lists U.S. federal government positions.
    country: "US",
    isRemote,
    salaryMin: Number.isFinite(salaryMin) ? salaryMin : undefined,
    salaryMax: Number.isFinite(salaryMax) ? salaryMax : undefined,
    salaryCurrency: salaryMin || salaryMax ? "USD" : undefined,
    applyUrl: d.ApplyURI?.[0] ?? d.PositionURI,
    postedAt: d.PublicationStartDate ?? d.PositionStartDate,
  };
}

export const usajobsAdapter: JobAdapter = {
  source: "usajobs",
  cadenceHours: 6,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    const apiKey = process.env.USAJOBS_API_KEY;
    const userAgent = process.env.USAJOBS_USER_AGENT;

    if (!apiKey || !userAgent) {
      errors.push({ source: "usajobs", message: "USAJOBS_API_KEY / USAJOBS_USER_AGENT not set" });
      return { source: "usajobs", jobs, errors };
    }

    const headers = { Host: "data.usajobs.gov", "User-Agent": userAgent, "Authorization-Key": apiKey };

    for (let page = 1; page <= PAGES_PER_RUN; page++) {
      try {
        const params = new URLSearchParams({ ResultsPerPage: String(RESULTS_PER_PAGE), Page: String(page) });
        const data = await fetchJson<UsaJobsResponse>(`https://data.usajobs.gov/api/search?${params}`, { headers });
        const items = data.SearchResult.SearchResultItems;
        if (items.length === 0) break;
        jobs.push(...items.map(normalize));
        if (jobs.length >= data.SearchResult.SearchResultCountAll) break;
      } catch (err) {
        errors.push({ source: "usajobs", message: `page ${page}: ${err instanceof Error ? err.message : String(err)}` });
        break;
      }
    }

    return { source: "usajobs", jobs, errors };
  },
};
