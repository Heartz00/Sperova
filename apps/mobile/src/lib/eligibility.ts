// Client-side read of the remote-eligibility columns the ingestion pipeline
// writes (packages/shared/src/lib/eligibility.ts decides them; this only
// interprets the stored result against the user's country). The matcher
// already drops jobs the user can't take, so "ineligible" here mostly
// covers jobs reached some other way, e.g. a saved application.

export type JobCategory = "ai_ml" | "data" | "software";

export const CATEGORY_LABELS: Record<JobCategory, string> = {
  ai_ml: "AI / ML",
  data: "Data",
  software: "Software",
};

export interface EligibilityFields {
  remoteScope: string | null;
  remoteCountries: string[];
  eligibilityEvidence: string | null;
}

export type EligibilityVerdict = "eligible" | "ineligible" | "unconfirmed";

export interface Eligibility {
  verdict: EligibilityVerdict;
  /** Short label for cards: "Open to Nigeria", "Eligibility unconfirmed". */
  label: string;
  /** Longer explanation for the job detail screen. */
  detail: string;
}

export function computeEligibility(job: EligibilityFields, userCountryCode: string | null, userCountryName: string | null): Eligibility {
  const place = userCountryName?.trim() || "your country";

  if (!userCountryCode) {
    return {
      verdict: "unconfirmed",
      label: "Eligibility unconfirmed",
      detail: "Add your country to your profile so Sperova can check where each job hires.",
    };
  }

  const quote = job.eligibilityEvidence ? ` The posting says: "${job.eligibilityEvidence}"` : "";

  switch (job.remoteScope) {
    case "worldwide":
      return { verdict: "eligible", label: `Open to ${place}`, detail: `Hires worldwide.${quote}` };
    case "restricted":
      return job.remoteCountries.includes(userCountryCode)
        ? { verdict: "eligible", label: `Open to ${place}`, detail: `Hires in a set of countries that includes ${place}.${quote}` }
        : { verdict: "ineligible", label: `Not open to ${place}`, detail: `Remote, but only hires in other countries.${quote}` };
    case "onsite":
      if (job.remoteCountries.length === 0) {
        return { verdict: "unconfirmed", label: "Location unclear", detail: "On-site role, and the posting doesn't make the country clear." };
      }
      return job.remoteCountries.includes(userCountryCode)
        ? { verdict: "eligible", label: `On-site in ${place}`, detail: `On-site role in ${place}.${quote}` }
        : { verdict: "ineligible", label: "Requires relocation", detail: `On-site role abroad -- you would need to relocate.${quote}` };
    case "unknown":
      return {
        verdict: "unconfirmed",
        label: "Eligibility unconfirmed",
        detail: "Remote, but the posting doesn't say which countries it hires from. Check with the employer before investing time in an application.",
      };
    default:
      return { verdict: "unconfirmed", label: "Eligibility unconfirmed", detail: "Sperova hasn't checked this posting's hiring locations yet." };
  }
}
