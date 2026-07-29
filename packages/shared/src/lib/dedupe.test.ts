import { describe, it, expect } from "vitest";
import {
  dedupeKey,
  normalizeCompanyName,
  normalizeTitle,
  normalizeLocation,
  pickPreferredDuplicate,
} from "./dedupe.js";
import type { NormalizedJob } from "../types/job.js";

function job(overrides: Partial<NormalizedJob>): NormalizedJob {
  return {
    source: "remotive",
    sourceJobId: "1",
    companyName: "Acme Inc.",
    title: "Backend Engineer",
    description: "short",
    location: "Austin, TX",
    isRemote: false,
    applyUrl: "https://example.com",
    ...overrides,
  };
}

describe("normalizeCompanyName", () => {
  it("strips common legal suffixes and punctuation", () => {
    expect(normalizeCompanyName("Acme, Inc.")).toBe("acme");
    expect(normalizeCompanyName("Widgets LLC")).toBe("widgets");
    expect(normalizeCompanyName("Global Corp.")).toBe("global");
  });

  it("is stable regardless of casing", () => {
    expect(normalizeCompanyName("ACME INC")).toBe(normalizeCompanyName("acme inc"));
  });
});

describe("normalizeTitle", () => {
  it("strips parenthetical qualifiers", () => {
    expect(normalizeTitle("Backend Engineer (Remote)")).toBe("backend engineer");
  });
});

describe("normalizeLocation", () => {
  it("keeps only the leading city component", () => {
    expect(normalizeLocation("Austin, TX, United States")).toBe("austin");
  });

  it("returns an empty string for missing location", () => {
    expect(normalizeLocation(undefined)).toBe("");
  });
});

describe("dedupeKey", () => {
  it("produces the same key for the same role posted with cosmetic differences", () => {
    const a = job({ companyName: "Acme Inc.", title: "Backend Engineer (Remote)", location: "Austin, TX" });
    const b = job({ companyName: "ACME", title: "Backend Engineer", location: "Austin, Texas" });
    expect(dedupeKey(a)).toBe(dedupeKey(b));
  });

  it("produces different keys for genuinely different roles", () => {
    const a = job({ title: "Backend Engineer" });
    const b = job({ title: "Frontend Engineer" });
    expect(dedupeKey(a)).not.toBe(dedupeKey(b));
  });
});

describe("pickPreferredDuplicate", () => {
  it("prefers a direct company ATS over an aggregator", () => {
    const direct = job({ source: "greenhouse" });
    const aggregator = job({ source: "remotive" });
    expect(pickPreferredDuplicate(direct, aggregator)).toBe(direct);
    expect(pickPreferredDuplicate(aggregator, direct)).toBe(direct);
  });

  it("falls back to the longer description when directness is tied", () => {
    const short = job({ source: "remotive", description: "short" });
    const long = job({ source: "remotive", description: "a much longer and more detailed description" });
    expect(pickPreferredDuplicate(short, long)).toBe(long);
  });
});
