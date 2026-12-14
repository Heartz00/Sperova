import { COUNTRIES, countryByCode, findCountries, findRegions, type BaseRegion } from "./geo.js";

/**
 * "Remote" doesn't mean "open to you". A large share of remote postings
 * only hire in one country (usually the US) for payroll/tax reasons, and
 * job seekers outside it -- Nigeria and India especially -- waste
 * applications on them. This decides, from the posting's own words, where
 * a remote role can actually hire.
 *
 * Regex heuristic, no LLM: it runs on every job in every ingestion run.
 * It is deliberately conservative -- it only reports "worldwide" or
 * "restricted" when the posting says so, and keeps the exact phrase it
 * relied on as evidence so the app can show the user why.
 */

export type RemoteScope = "onsite" | "worldwide" | "restricted" | "unknown";

export interface RemoteEligibility {
  scope: RemoteScope;
  /** ISO2 codes the posting hires in, with named regions expanded to their countries. Empty for worldwide/unknown. */
  countries: string[];
  /** Human-readable names of what was matched ("United States", "EMEA"), for display. */
  labels: string[];
  /** The location string or sentence the decision was based on. */
  evidence: string | null;
}

export interface EligibilityInput {
  isRemote: boolean;
  /** Titles often carry the hiring country: "Account Executive, France", "Engineer (LATAM)". */
  title?: string | null;
  location?: string | null;
  /** The source's own country field, when it has one -- a fallback for bare "Remote" locations. */
  country?: string | null;
  description?: string | null;
}

const WORLDWIDE_LOCATION =
  /\b(worldwide|world[- ]wide|anywhere|global(ly)?|international|all countries|any country|any location)\b/i;

// "Anywhere in the US" is not worldwide, so when the location also names a
// place, only these unambiguous words override it.
const STRONG_WORLDWIDE_LOCATION = /\b(worldwide|world[- ]wide|all countries|any country)\b/i;

const WORLDWIDE_DESCRIPTION =
  /\b(work from anywhere|anywhere in the world|from any country|hire (globally|worldwide|anywhere|from anywhere)|hiring (globally|worldwide|from anywhere)|open to candidates (worldwide|globally|anywhere|from anywhere)|location[- ]independent)\b/i;

// "Work from anywhere for 1 month each year" is a perk, not a hiring policy.
const TIME_LIMITED = /\b(per year|each year|a year|per annum|weeks?|months?|days?) (per|each|a) year\b|\bfor (up to )?\d+ (weeks?|months?|days?)\b/i;

// Phrases that introduce a hiring-location restriction. On their own they
// don't decide anything -- the sentence must also name a country or region.
const RESTRICTION_CUE = new RegExp(
  [
    String.raw`\b(must|need to|needs to|required to|should|have to)\s+(be\s+)?(currently\s+)?(based|located|resid(e|ing)|liv(e|ing))\b`,
    String.raw`\b(only|exclusively)\s+(open|available|accepting|considering|hiring|able to hire)\b`,
    String.raw`\b(open|available)\s+(only\s+)?to\s+(candidates|applicants|residents)\b`,
    String.raw`\b(candidates|applicants|employees|contractors)\s+(who are\s+)?(based|located|residing|living)\s+in\b`,
    String.raw`\bauthori[sz]ed to work in\b`,
    String.raw`\bwork authori[sz]ation\s+(in|for)\b`,
    String.raw`\bright to work in\b`,
    String.raw`\bresidents? of\b`,
    String.raw`\b(remote|hiring)\s+(only\s+)?(within|in)\s+(the\s+)?[A-Z]`,
    String.raw`\bU\.?S\.?[- ]based\b`,
    String.raw`\b(we can|we are able to|we're able to)\s+(only\s+)?(hire|employ)\b`,
  ].join("|"),
  "i",
);

function expandRegions(regions: BaseRegion[]): string[] {
  return COUNTRIES.filter((c) => regions.includes(c.region)).map((c) => c.code);
}

function placesIn(text: string): { countries: string[]; labels: string[] } {
  const countries = new Set<string>();
  const labels: string[] = [];
  for (const country of findCountries(text)) {
    countries.add(country.code);
    labels.push(country.name);
  }
  for (const region of findRegions(text)) {
    for (const code of expandRegions(region.regions)) countries.add(code);
    labels.push(region.label);
  }
  return { countries: [...countries].sort(), labels };
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+|•/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length < 400);
}

function clip(s: string, max = 200): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

function findRestrictionSentence(description: string): { sentence: string; countries: string[]; labels: string[] } | null {
  for (const sentence of sentences(description)) {
    if (!RESTRICTION_CUE.test(sentence)) continue;
    const places = placesIn(sentence);
    if (places.countries.length > 0) return { sentence, ...places };
  }
  return null;
}

export function inferRemoteEligibility(job: EligibilityInput): RemoteEligibility {
  const location = (job.location ?? "").trim();
  const description = job.description ?? "";

  const countryField = (job.country ?? "").trim();

  if (!job.isRemote) {
    const places = placesIn(`${location} ${countryField}`);
    return { scope: "onsite", countries: places.countries, labels: places.labels, evidence: location || countryField || null };
  }

  // A restriction stated in the description beats a looser location field
  // ("Remote - Worldwide" boards often carry "must be US-based" in the body).
  const restriction = findRestrictionSentence(description);

  // The location field is the strongest signal when it names places.
  const locationPlaces = placesIn(location);
  if (locationPlaces.countries.length > 0 && !STRONG_WORLDWIDE_LOCATION.test(location)) {
    return { scope: "restricted", countries: locationPlaces.countries, labels: locationPlaces.labels, evidence: clip(location) };
  }

  if (restriction) {
    return { scope: "restricted", countries: restriction.countries, labels: restriction.labels, evidence: clip(restriction.sentence) };
  }

  const title = (job.title ?? "").trim();
  const titlePlaces = placesIn(title);
  if (titlePlaces.countries.length > 0 && !WORLDWIDE_LOCATION.test(title)) {
    return { scope: "restricted", countries: titlePlaces.countries, labels: titlePlaces.labels, evidence: clip(title) };
  }

  if (WORLDWIDE_LOCATION.test(location)) {
    return { scope: "worldwide", countries: [], labels: [], evidence: clip(location) };
  }

  for (const sentence of sentences(description)) {
    if (!WORLDWIDE_DESCRIPTION.test(sentence) || TIME_LIMITED.test(sentence)) continue;
    // "Work from anywhere in the Philippines" is a restriction, not worldwide.
    const places = placesIn(sentence);
    if (places.countries.length > 0) {
      return { scope: "restricted", countries: places.countries, labels: places.labels, evidence: clip(sentence) };
    }
    return { scope: "worldwide", countries: [], labels: [], evidence: clip(sentence) };
  }

  // Last resort: the source filed the job under a country (Ashby's address,
  // Adzuna's per-country feed). Weaker than the posting's own words, so it
  // only applies when those said nothing.
  if (countryField) {
    const places = placesIn(countryField);
    if (places.countries.length > 0) {
      return { scope: "restricted", countries: places.countries, labels: places.labels, evidence: `Listed under ${countryField}` };
    }
  }

  return { scope: "unknown", countries: [], labels: [], evidence: null };
}

export type EligibilityVerdict = "eligible" | "ineligible" | "unconfirmed";

export interface EligibilityResult {
  verdict: EligibilityVerdict;
  detail: string;
}

function listLabels(labels: string[]): string {
  const unique = [...new Set(labels)];
  if (unique.length <= 3) return unique.join(", ");
  return `${unique.slice(0, 3).join(", ")} and ${unique.length - 3} more`;
}

/** Whether someone living in `userCountryCode` can take this job, with a one-line reason. */
export function eligibilityFor(e: RemoteEligibility, userCountryCode: string | null): EligibilityResult {
  const home = userCountryCode ? countryByCode(userCountryCode) : undefined;
  if (!home) return { verdict: "unconfirmed", detail: "Add your country to your profile to check eligibility." };

  switch (e.scope) {
    case "worldwide":
      return { verdict: "eligible", detail: `Open worldwide${e.evidence ? ` -- "${e.evidence}"` : ""}.` };
    case "restricted":
      return e.countries.includes(home.code)
        ? { verdict: "eligible", detail: `Hires in ${listLabels(e.labels)}, which includes ${home.name}.` }
        : { verdict: "ineligible", detail: `Remote, but only hires in ${listLabels(e.labels)}.` };
    case "onsite":
      if (e.countries.length === 0) return { verdict: "unconfirmed", detail: "On-site role with no clear country." };
      return e.countries.includes(home.code)
        ? { verdict: "eligible", detail: `On-site in ${home.name}.` }
        : { verdict: "ineligible", detail: `On-site in ${listLabels(e.labels)} -- would mean relocating.` };
    case "unknown":
      return { verdict: "unconfirmed", detail: "Remote, but the posting doesn't say which countries it hires from." };
  }
}
