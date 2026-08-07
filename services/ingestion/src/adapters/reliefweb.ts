import type { AdapterError, JobAdapter, NormalizedJob } from "@sperova/shared";
import { inferIsRemote, inferSeniority } from "@sperova/shared";
import { fetchJson, stripHtml } from "../lib/http.js";

// ReliefWeb requires a pre-approved appname (see docs/DECISIONS.md) -- this
// adapter is written against their documented v2 schema but hasn't been
// verified against a live response yet, unlike the others. Re-check field
// names against a real call as soon as RELIEFWEB_APPNAME is approved.
interface ReliefWebItem {
  id: string;
  fields: {
    title: string;
    body?: string;
    url_alias?: string;
    date?: { created?: string };
    country?: { name?: string }[];
    source?: { name?: string }[];
  };
}

interface ReliefWebResponse {
  data: ReliefWebItem[];
}

function normalize(item: ReliefWebItem): NormalizedJob {
  const description = stripHtml(item.fields.body ?? "");
  const location = item.fields.country?.[0]?.name;
  const companyName = item.fields.source?.[0]?.name ?? "Unknown organization";
  const title = item.fields.title;
  return {
    source: "reliefweb",
    sourceJobId: item.id,
    companyName,
    title,
    description,
    location,
    country: location,
    isRemote: inferIsRemote(title, location, description),
    seniority: inferSeniority(title, description),
    applyUrl: item.fields.url_alias ?? `https://reliefweb.int/node/${item.id}`,
    postedAt: item.fields.date?.created,
  };
}

export const reliefwebAdapter: JobAdapter = {
  source: "reliefweb",
  cadenceHours: 24,
  async run() {
    const jobs: NormalizedJob[] = [];
    const errors: AdapterError[] = [];
    // GitHub Actions sets a referenced-but-missing secret to "" rather than
    // leaving it unset, so `??` alone wouldn't fall back here -- `||` does.
    // Default is the approved appname (ReliefWeb adjusted our request to
    // meet their naming standards) -- see docs/DECISIONS.md.
    const appname = process.env.RELIEFWEB_APPNAME || "sperova-jobsearch-kly7";

    try {
      const params = new URLSearchParams({ appname, limit: "200" });
      for (const field of ["title", "body", "url_alias", "date", "country", "source"]) {
        params.append("fields[include][]", field);
      }
      const data = await fetchJson<ReliefWebResponse>(`https://api.reliefweb.int/v2/jobs?${params}`);
      jobs.push(...data.data.map(normalize));
    } catch (err) {
      errors.push({ source: "reliefweb", message: err instanceof Error ? err.message : String(err) });
    }

    return { source: "reliefweb", jobs, errors };
  },
};
