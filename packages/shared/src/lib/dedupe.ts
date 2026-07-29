import type { NormalizedJob } from "../types/job.js";

const COMPANY_SUFFIXES =
  /\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|plc|llp|pllc)\.?\b/gi;

function squash(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeCompanyName(name: string): string {
  return squash(name.replace(COMPANY_SUFFIXES, ""));
}

export function normalizeTitle(title: string): string {
  return squash(title.replace(/\(.*?\)/g, ""));
}

export function normalizeLocation(location?: string): string {
  if (!location) return "";
  return squash(location.replace(/\(.*?\)/g, "").split(",")[0] ?? "");
}

/** Fuzzy dedupe key: (company, normalized title, location) per spec section 4.1. */
export function dedupeKey(job: Pick<NormalizedJob, "companyName" | "title" | "location">): string {
  return [
    normalizeCompanyName(job.companyName),
    normalizeTitle(job.title),
    normalizeLocation(job.location),
  ].join("|");
}

/**
 * When the same role is seen from multiple sources, the most direct apply
 * link wins -- a company's own ATS beats an aggregator that just links out
 * to it, per spec section 4.1 step 3. Order here is most- to least-direct;
 * unlisted sources sort last (treated as aggregators).
 */
export const SOURCE_DIRECTNESS_RANK = [
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "usajobs",
  "reliefweb",
  "remotive",
  "remoteok",
  "adzuna",
  "jsearch",
];

function directness(source: string): number {
  const idx = SOURCE_DIRECTNESS_RANK.indexOf(source);
  return idx === -1 ? SOURCE_DIRECTNESS_RANK.length : idx;
}

/** Given two normalized jobs that dedupe to the same key, pick which one to keep. */
export function pickPreferredDuplicate(a: NormalizedJob, b: NormalizedJob): NormalizedJob {
  const rankDiff = directness(a.source) - directness(b.source);
  if (rankDiff !== 0) return rankDiff < 0 ? a : b;
  return a.description.length >= b.description.length ? a : b;
}
