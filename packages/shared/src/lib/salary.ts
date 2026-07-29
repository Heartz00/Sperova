export interface ParsedSalary {
  min?: number;
  max?: number;
  currency?: string;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  "$": "USD",
  "£": "GBP",
  "€": "EUR",
  "₦": "NGN",
  "₹": "INR",
};

const CURRENCY_CODES = new Set([
  "USD", "GBP", "EUR", "NGN", "INR", "CAD", "AUD", "ZAR", "KES", "GHS", "PKR",
]);

// Generous enough to cover a large nominal salary in any supported currency
// (including high-NGN-value figures), while rejecting garbage: descriptions
// are full of unrelated big numbers -- embedded timestamps, tracking IDs,
// phone numbers -- that a bare digit-run regex can't tell from a salary.
// Also keeps values safely inside Postgres `integer` (max ~2.1 billion).
const MAX_PLAUSIBLE_SALARY = 500_000_000;

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, "").trim();
  const kMatch = cleaned.match(/^([\d.]+)\s*k$/i);
  if (kMatch) return Math.round(parseFloat(kMatch[1]!) * 1000);
  return Math.round(parseFloat(cleaned));
}

function isPlausibleSalary(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value <= MAX_PLAUSIBLE_SALARY;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CURRENCY_PREFIX_ALTERNATION = [
  ...Object.keys(CURRENCY_SYMBOLS).map(escapeRegex),
  ...CURRENCY_CODES,
].join("|");

/**
 * Best-effort heuristic parse of a free-text salary string into a numeric
 * range + currency. Deliberately conservative: returns null rather than a
 * guess when the text doesn't look like a salary at all. No LLM involved --
 * this runs on every job during ingestion, so it has to be cheap.
 */
export function parseSalaryString(text: string | null | undefined): ParsedSalary | null {
  if (!text) return null;

  const numberToken = "[\\d][\\d,]*(?:\\.\\d+)?\\s*[kK]?";
  // Each number in a range may carry its own currency prefix (e.g.
  // "$100,000 - $80,000"), which has to be skipped over, not required to
  // repeat, and not confused with the digits themselves.
  const prefixedNumber = `(?:${CURRENCY_PREFIX_ALTERNATION})?\\s*(${numberToken})`;
  const rangeRe = new RegExp(`${prefixedNumber}\\s*(?:-|–|to)\\s*${prefixedNumber}`, "i");

  const rangeMatch = text.match(rangeRe);

  let currency: string | undefined;
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (text.includes(symbol)) {
      currency = code;
      break;
    }
  }
  if (!currency) {
    const codeMatch = text.toUpperCase().match(/\b([A-Z]{3})\b/);
    if (codeMatch && CURRENCY_CODES.has(codeMatch[1]!)) {
      currency = codeMatch[1];
    }
  }

  if (rangeMatch) {
    const min = parseNumber(rangeMatch[1]!);
    const max = parseNumber(rangeMatch[2]!);
    if (isPlausibleSalary(min) && isPlausibleSalary(max)) {
      return { min: Math.min(min, max), max: Math.max(min, max), currency };
    }
  }

  const singleMatch = text.match(new RegExp(numberToken));
  if (singleMatch && currency) {
    const value = parseNumber(singleMatch[0]);
    if (isPlausibleSalary(value)) {
      return { min: value, currency };
    }
  }

  return null;
}
