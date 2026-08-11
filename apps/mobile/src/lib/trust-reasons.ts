// jobs.trust_reasons stores an array of TrustReason objects
// ({ signal, score, maxScore, detail }, see packages/shared/src/types/job.ts),
// not plain strings -- the Triad only wants the human-readable detail line.
export function extractTrustReasons(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => (r && typeof r === "object" && typeof (r as { detail?: unknown }).detail === "string" ? (r as { detail: string }).detail : null))
    .filter((d): d is string => d !== null);
}
