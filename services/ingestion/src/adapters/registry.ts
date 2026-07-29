import type { JobAdapter } from "@sperova/shared";

/**
 * Populated as adapters are built (spec section 4.1: Greenhouse, Lever,
 * Ashby, Workable, Adzuna, JSearch, Remotive, RemoteOK, USAJobs, ReliefWeb).
 * Empty for now -- pipeline mechanics (dedupe, upsert, expiry) are proven
 * via src/pipeline.test.ts using a fake adapter instead of a real source.
 */
export const adapters: JobAdapter[] = [];
