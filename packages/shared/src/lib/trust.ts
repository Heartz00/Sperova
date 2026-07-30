import type { NormalizedJob, TrustBadge, TrustReason } from "../types/job.js";

// Legitimate ATS/job-board infrastructure -- an apply link hosted here is
// trustworthy even when it doesn't match the company's own domain (spec
// section 4.2: "or a known ATS host").
const KNOWN_ATS_HOSTS = [
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
  "usajobs.gov",
  "reliefweb.int",
  "remotive.com",
  "remoteok.com",
];

// Aggregators that redirect through their own domain rather than linking
// straight to the source -- not inherently untrustworthy, just unverifiable
// without following the redirect, so scored as partial credit.
const AGGREGATOR_REDIRECT_HOSTS = ["adzuna.com"];

const URL_SHORTENER_HOSTS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd"];

// Sources fetched through our own verified integration (a company-board API
// we called directly, or an official government/NGO API) -- the trust here
// comes from the verified *channel*, not from the apply_url's hostname.
// Many companies host their Greenhouse/Lever/etc. board on a fully custom
// domain (mongodb.com, jobs.elastic.co) that won't match any hardcoded ATS
// host list, but the listing is exactly as verified as if it had. Aggregator
// sources (Adzuna, JSearch) are deliberately excluded -- we don't control or
// verify which employer site they ultimately point to.
const VERIFIED_CHANNEL_SOURCES = new Set([
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "usajobs",
  "reliefweb",
  "remotive",
  "remoteok",
]);

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function matchesDomain(hostname: string, domain: string): boolean {
  const d = domain.toLowerCase().replace(/^www\./, "");
  return hostname === d || hostname.endsWith(`.${d}`);
}

/**
 * Domain integrity (spec section 4.2, weight 30): does the apply link
 * resolve to the company's own domain or a known ATS host? A mismatch is
 * the #1 scam tell, so anything we can't verify gets a middling score
 * rather than a confident pass or fail.
 */
export function scoreDomainIntegrity(
  job: Pick<NormalizedJob, "applyUrl" | "companyDomain" | "source">
): TrustReason {
  const MAX = 30;
  const signal = "domain_integrity" as const;
  const hostname = hostnameOf(job.applyUrl);

  if (!hostname || !job.applyUrl.toLowerCase().startsWith("https://")) {
    return { signal, score: 0, maxScore: MAX, detail: "Apply link is missing or not HTTPS -- cannot verify." };
  }
  if (URL_SHORTENER_HOSTS.includes(hostname)) {
    return {
      signal,
      score: 0,
      maxScore: MAX,
      detail: `Apply link uses a URL shortener (${hostname}) -- a common tactic to hide the real destination.`,
    };
  }
  if (job.companyDomain && matchesDomain(hostname, job.companyDomain)) {
    return { signal, score: MAX, maxScore: MAX, detail: `Apply link resolves to the company's own domain (${hostname}).` };
  }
  const knownAts = KNOWN_ATS_HOSTS.find((h) => matchesDomain(hostname, h));
  if (knownAts) {
    return { signal, score: MAX, maxScore: MAX, detail: `Apply link is hosted on a known ATS/job-board platform (${hostname}).` };
  }
  if (VERIFIED_CHANNEL_SOURCES.has(job.source)) {
    return {
      signal,
      score: MAX,
      maxScore: MAX,
      detail: `Sourced via a verified ATS/board integration (${job.source}) -- apply link (${hostname}) is the company's configured board domain.`,
    };
  }
  const aggregator = AGGREGATOR_REDIRECT_HOSTS.find((h) => matchesDomain(hostname, h));
  if (aggregator) {
    return {
      signal,
      score: 15,
      maxScore: MAX,
      detail: `Apply link routes through an aggregator redirect (${hostname}) rather than a direct destination.`,
    };
  }
  return {
    signal,
    score: 18,
    maxScore: MAX,
    detail: `Apply link host (${hostname}) doesn't match a known company domain or trusted platform -- unverified, not necessarily unsafe.`,
  };
}

/**
 * Freshness (spec section 4.2, weight 20): decay by posting age. A listing
 * with no date at all is treated as unverifiable, not automatically bad.
 */
export function scoreFreshness(postedAt: string | undefined, now: Date = new Date()): TrustReason {
  const MAX = 20;
  const signal = "freshness" as const;

  if (!postedAt) {
    return { signal, score: 10, maxScore: MAX, detail: "No posting date available -- cannot verify freshness." };
  }
  const posted = new Date(postedAt);
  if (Number.isNaN(posted.getTime())) {
    return { signal, score: 10, maxScore: MAX, detail: "Posting date is unparseable -- cannot verify freshness." };
  }

  const ageDays = Math.round((now.getTime() - posted.getTime()) / (1000 * 60 * 60 * 24));
  if (ageDays <= 14) return { signal, score: MAX, maxScore: MAX, detail: `Posted ${Math.max(ageDays, 0)} day(s) ago.` };
  if (ageDays <= 30) return { signal, score: 15, maxScore: MAX, detail: `Posted ${ageDays} days ago.` };
  if (ageDays <= 60) return { signal, score: 8, maxScore: MAX, detail: `Posted ${ageDays} days ago -- getting stale.` };
  return { signal, score: 2, maxScore: MAX, detail: `Posted ${ageDays} days ago -- likely stale or a ghost listing.` };
}

/**
 * Ghost-job signals (spec section 4.2, weight 20). Simplified to the one
 * sub-signal computable without new schema/history (identical posting
 * duplicated across many locations at once, a classic ghost-job pattern);
 * see docs/DECISIONS.md for what's deferred and why. `duplicateLocationCount`
 * is the number of distinct locations this same (company, title) appears at
 * in the current batch -- computed by the caller across the whole run.
 */
export function scoreGhostSignals(duplicateLocationCount: number): TrustReason {
  const MAX = 20;
  const signal = "ghost_signals" as const;

  if (duplicateLocationCount <= 1) {
    return { signal, score: MAX, maxScore: MAX, detail: "No duplicate postings detected for this role." };
  }
  if (duplicateLocationCount <= 4) {
    return {
      signal,
      score: 14,
      maxScore: MAX,
      detail: `Same role posted in ${duplicateLocationCount} locations -- plausible for a multi-site employer.`,
    };
  }
  if (duplicateLocationCount <= 10) {
    return {
      signal,
      score: 6,
      maxScore: MAX,
      detail: `Same role posted in ${duplicateLocationCount} locations -- a common ghost-job pattern.`,
    };
  }
  return {
    signal,
    score: 0,
    maxScore: MAX,
    detail: `Same role posted in ${duplicateLocationCount} locations simultaneously -- strong ghost-job signal.`,
  };
}

/**
 * Transparency (spec section 4.2, weight 15): salary disclosed? concrete
 * (substantive, not boilerplate-thin) requirements? "Named team/manager" is
 * dropped as too unreliable to detect by regex -- see docs/DECISIONS.md.
 */
export function scoreTransparency(job: Pick<NormalizedJob, "salaryMin" | "salaryMax" | "description">): TrustReason {
  const MAX = 15;
  const signal = "transparency" as const;
  const notes: string[] = [];
  let score = 0;

  if (job.salaryMin || job.salaryMax) {
    score += 9;
    notes.push("salary disclosed");
  } else {
    notes.push("no salary disclosed");
  }

  const wordCount = job.description.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount >= 80) {
    score += 6;
    notes.push("substantive job description");
  } else {
    notes.push("very short job description");
  }

  return { signal, score, maxScore: MAX, detail: `Transparency check: ${notes.join(", ")}.` };
}

// Deliberately loose/cheap pre-filter (spec section 4.2): over-triggering is
// fine when an LLM confirms or clears the flag, since only flagged jobs incur
// a call at all. Mirrors the classifier's documented signals: fee requests,
// personal-email contact, messaging-app-only contact, urgency language.
const SCAM_HEURISTIC_PATTERNS: RegExp[] = [
  /\b(processing|registration|training|application)\s+fee\b/i,
  /\bpay(?:ment)?\s+(?:is\s+)?required\s+(?:before|to)\b/i,
  /\bsend\s+(?:your\s+)?(?:id|bank\s+details|bvn|ssn|social\s+security)\b/i,
  /\bwhats\s?app\s+only\b/i,
  /\btelegram\s+only\b/i,
  /\bstart\s+(?:work\s+)?immediately[,.]?\s+no\s+experience\b/i,
  /\bgmail\.com\b/i,
  /\byahoo\.com\b/i,
];

export function tripsScamHeuristic(description: string): boolean {
  return SCAM_HEURISTIC_PATTERNS.some((pattern) => pattern.test(description));
}

/**
 * Used when no LLM classifier is available (spec's graceful-degradation
 * principle): a heuristic hit gets scored down directly instead of the full
 * benign default, rather than silently skipping the signal.
 */
export function scoreScamPatternFallback(flagged: boolean): TrustReason {
  const MAX = 15;
  const signal = "scam_pattern" as const;
  if (!flagged) {
    return { signal, score: MAX, maxScore: MAX, detail: "No obvious scam-pattern language detected." };
  }
  return {
    signal,
    score: 3,
    maxScore: MAX,
    detail: "Heuristic scam-pattern language detected (e.g. fee requests, personal contact channels) -- not confirmed by an LLM classifier.",
  };
}

export function combineTrustScore(reasons: TrustReason[]): number {
  return reasons.reduce((sum, r) => sum + r.score, 0);
}

/** Badge thresholds per spec section 4.2. "hidden" jobs are never surfaced to users. */
export function deriveTrustBadge(score: number): TrustBadge {
  if (score >= 70) return "verified";
  if (score >= 40) return "caution";
  return "hidden";
}
