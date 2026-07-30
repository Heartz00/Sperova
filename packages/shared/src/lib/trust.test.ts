import { describe, it, expect } from "vitest";
import {
  scoreDomainIntegrity,
  scoreFreshness,
  scoreGhostSignals,
  scoreTransparency,
  tripsScamHeuristic,
  scoreScamPatternFallback,
  combineTrustScore,
  deriveTrustBadge,
} from "./trust.js";

describe("scoreDomainIntegrity", () => {
  it("gives full marks for a company-domain match", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://careers.acme.com/job/1", companyDomain: "acme.com", source: "adzuna" });
    expect(r.score).toBe(30);
  });

  it("gives full marks for a known ATS host even without a company domain match", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://jobs.lever.co/acme/123", companyDomain: undefined, source: "adzuna" });
    expect(r.score).toBe(30);
  });

  it("gives full marks for a verified-channel source on its own custom board domain", () => {
    // Regression: a Greenhouse-hosted board on a fully custom company domain
    // (mongodb.com, jobs.elastic.co) was scoring 18/30 as "unverified" even
    // though the listing came from our own verified Greenhouse API call --
    // the trust comes from the channel, not a hostname pattern match.
    const r = scoreDomainIntegrity({
      applyUrl: "https://www.mongodb.com/careers/job/123",
      companyDomain: undefined,
      source: "greenhouse",
    });
    expect(r.score).toBe(30);
  });

  it("does NOT auto-trust an aggregator source just because it's in our source list", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://some-random-site.example/apply", companyDomain: undefined, source: "adzuna" });
    expect(r.score).toBe(18);
  });

  it("gives partial credit for an aggregator redirect", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://www.adzuna.com/land/ad/123", companyDomain: undefined, source: "adzuna" });
    expect(r.score).toBe(15);
  });

  it("zeroes out a non-HTTPS link even from a verified-channel source", () => {
    const r = scoreDomainIntegrity({ applyUrl: "http://acme.com/apply", companyDomain: "acme.com", source: "greenhouse" });
    expect(r.score).toBe(0);
  });

  it("zeroes out a URL shortener even from a verified-channel source", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://bit.ly/xyz", companyDomain: undefined, source: "greenhouse" });
    expect(r.score).toBe(0);
  });

  it("zeroes out a malformed URL", () => {
    const r = scoreDomainIntegrity({ applyUrl: "not-a-url", companyDomain: undefined, source: "adzuna" });
    expect(r.score).toBe(0);
  });

  it("gives a middling score for an unverifiable but plausible host from an aggregator", () => {
    const r = scoreDomainIntegrity({ applyUrl: "https://careers.somecompany.io/job/1", companyDomain: undefined, source: "jsearch" });
    expect(r.score).toBe(18);
  });
});

describe("scoreFreshness", () => {
  const now = new Date("2026-07-29T00:00:00Z");

  it("gives full marks for a very recent posting", () => {
    const r = scoreFreshness("2026-07-25T00:00:00Z", now);
    expect(r.score).toBe(20);
  });

  it("decays for a 3-week-old posting", () => {
    const r = scoreFreshness("2026-07-05T00:00:00Z", now); // 24 days ago
    expect(r.score).toBe(15);
  });

  it("decays further for a 2-month-old posting", () => {
    const r = scoreFreshness("2026-05-30T00:00:00Z", now);
    expect(r.score).toBe(8);
  });

  it("scores very low for a stale 90+ day posting", () => {
    const r = scoreFreshness("2026-04-01T00:00:00Z", now);
    expect(r.score).toBe(2);
  });

  it("treats a missing date as unverifiable, not a penalty to zero", () => {
    const r = scoreFreshness(undefined, now);
    expect(r.score).toBe(10);
  });

  it("treats an unparseable date as unverifiable", () => {
    const r = scoreFreshness("not-a-date", now);
    expect(r.score).toBe(10);
  });
});

describe("scoreGhostSignals", () => {
  it("gives full marks with no duplicates", () => {
    expect(scoreGhostSignals(1).score).toBe(20);
    expect(scoreGhostSignals(0).score).toBe(20);
  });

  it("gives most credit for a small, plausible multi-site spread", () => {
    expect(scoreGhostSignals(3).score).toBe(14);
  });

  it("penalizes a mid-range spread", () => {
    expect(scoreGhostSignals(8).score).toBe(6);
  });

  it("zeroes out a large simultaneous multi-location posting", () => {
    expect(scoreGhostSignals(25).score).toBe(0);
  });
});

describe("scoreTransparency", () => {
  const longDescription = Array(100).fill("word").join(" ");
  const shortDescription = "short posting";

  it("gives full marks for salary + substantive description", () => {
    const r = scoreTransparency({ salaryMin: 80000, salaryMax: 100000, description: longDescription });
    expect(r.score).toBe(15);
  });

  it("gives partial credit for salary only", () => {
    const r = scoreTransparency({ salaryMin: 80000, description: shortDescription });
    expect(r.score).toBe(9);
  });

  it("gives partial credit for description only", () => {
    const r = scoreTransparency({ description: longDescription });
    expect(r.score).toBe(6);
  });

  it("gives zero for neither", () => {
    const r = scoreTransparency({ description: shortDescription });
    expect(r.score).toBe(0);
  });
});

describe("tripsScamHeuristic", () => {
  it("flags fee requests", () => {
    expect(tripsScamHeuristic("A small registration fee is required before you start.")).toBe(true);
  });

  it("flags WhatsApp-only contact", () => {
    expect(tripsScamHeuristic("Contact us on WhatsApp only for next steps.")).toBe(true);
  });

  it("flags personal email domains", () => {
    expect(tripsScamHeuristic("Send your CV to recruiter123@gmail.com")).toBe(true);
  });

  it("does not flag an ordinary job description", () => {
    expect(
      tripsScamHeuristic("We are looking for a backend engineer with 3+ years of experience in Node.js.")
    ).toBe(false);
  });
});

describe("scoreScamPatternFallback", () => {
  it("gives full marks when not flagged", () => {
    expect(scoreScamPatternFallback(false).score).toBe(15);
  });

  it("scores down (not to zero) when flagged without LLM confirmation", () => {
    expect(scoreScamPatternFallback(true).score).toBe(3);
  });
});

describe("combineTrustScore + deriveTrustBadge", () => {
  it("sums reason scores", () => {
    const total = combineTrustScore([
      { signal: "domain_integrity", score: 30, maxScore: 30, detail: "" },
      { signal: "freshness", score: 20, maxScore: 20, detail: "" },
      { signal: "ghost_signals", score: 20, maxScore: 20, detail: "" },
      { signal: "transparency", score: 15, maxScore: 15, detail: "" },
      { signal: "scam_pattern", score: 15, maxScore: 15, detail: "" },
    ]);
    expect(total).toBe(100);
  });

  it("badges >=70 as verified, 40-69 as caution, <40 as hidden", () => {
    expect(deriveTrustBadge(100)).toBe("verified");
    expect(deriveTrustBadge(70)).toBe("verified");
    expect(deriveTrustBadge(69)).toBe("caution");
    expect(deriveTrustBadge(40)).toBe("caution");
    expect(deriveTrustBadge(39)).toBe("hidden");
    expect(deriveTrustBadge(0)).toBe("hidden");
  });
});
