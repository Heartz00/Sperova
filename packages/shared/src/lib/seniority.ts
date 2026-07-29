import type { Seniority } from "../types/job.js";

const PATTERNS: Array<[Seniority, RegExp]> = [
  [
    "intern",
    /\b(intern(ship)?|nysc|industrial\s+training|co-?op)\b/i,
  ],
  [
    "executive",
    /\b(chief\s+\w+\s+officer|\bc[etfmox]o\b|vice\s+president|\bvp\b|director|executive)\b/i,
  ],
  [
    "lead",
    /\b(lead|principal|head\s+of|staff)\b/i,
  ],
  [
    "senior",
    /\b(senior|sr\.?)\b/i,
  ],
  [
    "entry",
    /\b(entry[- ]level|junior|jr\.?|graduate|new\s?grad|associate|trainee|fresher)\b/i,
  ],
];

/**
 * Regex heuristic, not an LLM call -- this runs on every job during
 * ingestion (spec section 4.1, normalize stage). Title is checked first
 * since it's the highest-signal field; description is a fallback for
 * postings with an uninformative title.
 */
export function inferSeniority(title: string, description?: string): Seniority | undefined {
  for (const [level, pattern] of PATTERNS) {
    if (pattern.test(title)) return level;
  }
  if (description) {
    for (const [level, pattern] of PATTERNS) {
      if (pattern.test(description.slice(0, 500))) return level;
    }
  }
  return undefined;
}
