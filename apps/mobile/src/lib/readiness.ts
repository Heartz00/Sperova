export interface ReadinessJob {
  seniority: string | null;
  isRemote: boolean;
  country: string | null;
  location: string | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
}

export interface ReadinessProfile {
  seniority: string | null;
  country: string | null;
  salaryMin: number | null;
  currency: string | null;
}

// Readiness is a structural-fit proxy -- seniority band, location/remote
// fit, and salary floor -- computed from data we already have. It is
// deliberately distinct from Match (semantic similarity) and Trust
// (posting integrity). A full skills-gap Readiness score is a separate,
// richer signal (see lib/skills-gap.ts) surfaced on the job detail screen;
// this proxy is what's cheap enough to compute for every card on Today.
export function computeReadiness(job: ReadinessJob, profile: ReadinessProfile | null): { pct: number; reasons: string[] } {
  const reasons: string[] = [];
  let points = 0;
  let maxPoints = 0;

  maxPoints += 40;
  if (!profile?.seniority || !job.seniority) {
    points += 20;
    reasons.push("Seniority level not fully specified on one side, so this is a partial signal.");
  } else if (profile.seniority === job.seniority) {
    points += 40;
    reasons.push(`Seniority matches -- you're ${profile.seniority}, they want ${job.seniority}.`);
  } else {
    reasons.push(`Seniority gap -- you're ${profile.seniority}, they want ${job.seniority}.`);
  }

  maxPoints += 30;
  if (job.isRemote) {
    points += 30;
    reasons.push("This role is remote.");
  } else if (!profile?.country || !job.country) {
    points += 15;
  } else if (job.country.toLowerCase().includes(profile.country.toLowerCase()) || profile.country.toLowerCase().includes(job.country.toLowerCase())) {
    points += 30;
    reasons.push(`Location fits -- ${job.location ?? job.country}.`);
  } else {
    reasons.push(`Location may not fit -- role is in ${job.country}.`);
  }

  maxPoints += 30;
  if (!profile?.salaryMin || !job.salaryMax || !job.salaryCurrency || !profile.currency || job.salaryCurrency !== profile.currency) {
    points += 15;
    reasons.push("Salary not disclosed or not comparable, so this can't be confirmed.");
  } else if (job.salaryMax >= profile.salaryMin) {
    points += 30;
    reasons.push("Salary range meets your minimum.");
  } else {
    reasons.push("Salary range is below your stated minimum.");
  }

  return { pct: Math.round((points / maxPoints) * 100), reasons };
}
