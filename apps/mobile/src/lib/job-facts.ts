// Small display helpers for the facts a job seeker checks before applying:
// how fresh a posting is, when it closes, where it came from, and whether
// it's verified for them. "Not disclosed" is said explicitly rather than
// leaving a gap, so a missing salary never reads as an oversight.

import type { Eligibility } from "@/lib/eligibility";

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(fromIso: string, to = Date.now()): number {
  return Math.floor((to - new Date(fromIso).getTime()) / DAY_MS);
}

/** "New today", "Posted 3d ago", or null when the source gave no date. */
export function postedLabel(postedAt: string | null): string | null {
  if (!postedAt) return null;
  const days = daysBetween(postedAt);
  if (days <= 0) return "New today";
  if (days === 1) return "Posted yesterday";
  if (days < 30) return `Posted ${days}d ago`;
  return `Posted ${Math.floor(days / 30)}mo ago`;
}

export function isNew(postedAt: string | null): boolean {
  return postedAt !== null && Date.now() - new Date(postedAt).getTime() < DAY_MS;
}

/** "Closes in 4 days" when a closing date is published and near; null otherwise. */
export function closesLabel(expiresAt: string | null, withinDays = 14): string | null {
  if (!expiresAt) return null;
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS);
  if (days < 0) return "Closed";
  if (days === 0) return "Closes today";
  if (days > withinDays) return null;
  return `Closes in ${days} day${days === 1 ? "" : "s"}`;
}

export function deadlineText(expiresAt: string | null): string {
  return expiresAt ? new Date(expiresAt).toLocaleDateString() : "Not disclosed";
}

const EMPLOYMENT_LABELS: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
};

const SENIORITY_LABELS: Record<string, string> = {
  intern: "Intern",
  entry: "Junior",
  mid: "Intermediate",
  senior: "Senior",
  lead: "Lead",
  executive: "Executive",
};

export function employmentLabel(type: string | null): string {
  return (type && EMPLOYMENT_LABELS[type]) || "Not disclosed";
}

export function seniorityLabel(seniority: string | null): string {
  return (seniority && SENIORITY_LABELS[seniority]) || "Not disclosed";
}

export function salaryText(min: number | null, max: number | null, currency: string | null): string {
  if (!min && !max) return "Salary not disclosed";
  const range = min && max && min !== max ? `${min.toLocaleString()}-${max.toLocaleString()}` : (max ?? min)!.toLocaleString();
  return `${range} ${currency ?? ""}`.trim();
}

// Where each ingestion source's jobs come from, for the "Listed on" line.
// Himalayas and Jobicy require visible attribution in their API terms.
const SOURCE_LABELS: Record<string, string> = {
  greenhouse: "the company's careers page (Greenhouse)",
  lever: "the company's careers page (Lever)",
  ashby: "the company's careers page (Ashby)",
  workable: "the company's careers page (Workable)",
  remotive: "Remotive",
  remoteok: "Remote OK",
  reliefweb: "ReliefWeb",
  adzuna: "Adzuna",
  usajobs: "USAJOBS",
  jsearch: "Google Jobs (via JSearch)",
  himalayas: "Himalayas",
  jobicy: "Jobicy",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

export type VerificationStatus = "verified" | "partial" | "excluded";

/**
 * The brief's three tiers. Verified: a credible posting (trust >= 70, the
 * same bar as the trust badge) that confirms it hires where the user lives.
 * Partially verified: credible enough to show (trust >= 40, the matcher's
 * floor) but something -- eligibility or trust -- still needs checking.
 */
export function verificationStatus(trustScore: number | null, eligibility: Eligibility): VerificationStatus {
  if (eligibility.verdict === "ineligible") return "excluded";
  if (eligibility.verdict === "eligible" && (trustScore ?? 0) >= 70) return "verified";
  return "partial";
}

export function verificationReason(trustScore: number | null, eligibility: Eligibility): string {
  const status = verificationStatus(trustScore, eligibility);
  if (status === "verified") return "Verified: credible posting, and it hires where you live.";
  if (status === "excluded") return "Not open to you.";
  const gaps: string[] = [];
  if (eligibility.verdict !== "eligible") gaps.push("it doesn't confirm it hires where you live");
  if ((trustScore ?? 0) < 70) gaps.push("some trust signals are weak");
  return `Partially verified: ${gaps.join(", and ")}.`;
}
