import type { JobCategory } from "../lib/category.js";
import type { RemoteEligibility } from "../lib/eligibility.js";

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contract"
  | "internship"
  | "temporary";

export type Seniority = "intern" | "entry" | "mid" | "senior" | "lead" | "executive";

export type JobStatus = "live" | "expired";

/** What an adapter produces after fetching + normalizing one source's raw job shape. */
export interface NormalizedJob {
  source: string;
  sourceJobId: string;
  companyName: string;
  companyDomain?: string;
  atsType?: string;
  title: string;
  description: string;
  location?: string;
  country?: string;
  isRemote: boolean;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  employmentType?: EmploymentType;
  seniority?: Seniority;
  applyUrl: string;
  postedAt?: string;
  /** The source's own closing date, when it publishes one (Himalayas, Jobicy). */
  expiresAt?: string;
  /** Filled in by the trust-scoring pipeline stage (spec section 4.2), after normalize/dedupe. */
  trustScore?: number;
  trustReasons?: TrustReason[];
  /** Filled in by the embed pipeline stage (spec section 4.1 step 6). 384-dim, gte-small. */
  embedding?: number[];
  /** Filled in by the classify pipeline stage: job family from the title. */
  category?: JobCategory | null;
  /**
   * Where a remote role can actually hire. Adapters whose source states it
   * explicitly (Himalayas' locationRestrictions) set it; otherwise the
   * classify stage infers it from the posting text.
   */
  remoteEligibility?: RemoteEligibility;
}

export type TrustBadge = "verified" | "caution" | "hidden";

/** One scored signal contributing to a job's trust score -- the explanation IS the feature (spec section 4.2). */
export interface TrustReason {
  signal: "domain_integrity" | "freshness" | "ghost_signals" | "transparency" | "scam_pattern";
  score: number;
  maxScore: number;
  detail: string;
}

export interface AdapterError {
  source: string;
  message: string;
  context?: unknown;
}

export interface AdapterResult {
  source: string;
  jobs: NormalizedJob[];
  errors: AdapterError[];
}

export interface JobAdapter {
  source: string;
  /**
   * How often this source is refetched, in hours (spec section 4.1: high-churn
   * sources hourly, others every 6h, full refresh daily). The pipeline expires
   * a source's jobs after 3 missed cycles at this cadence (spec: "not seen in
   * 3 consecutive runs").
   */
  cadenceHours: number;
  /**
   * The source only exposes a recent window (Jobicy: last 7 days), so a job
   * missing from a fetch may still be open. These jobs expire on their own
   * expiresAt instead of after 3 missed fetches.
   */
  expiresBySourceDate?: boolean;
  run(): Promise<AdapterResult>;
}

/** Shape of a row in public.jobs, as written by the pipeline's upsert stage. */
export interface JobRow {
  id?: string;
  source: string;
  source_job_id: string;
  company_id: string | null;
  title: string;
  description: string;
  description_hash: string;
  location: string | null;
  country: string | null;
  is_remote: boolean;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  employment_type: string | null;
  seniority: string | null;
  apply_url: string;
  posted_at: string | null;
  expires_at: string | null;
  last_seen_at: string;
  status: JobStatus;
  trust_score: number | null;
  trust_reasons: TrustReason[];
  embedding: number[] | null;
  category: JobCategory | null;
  remote_scope: string | null;
  remote_countries: string[];
  eligibility_evidence: string | null;
}
