import { describe, it, expect } from "vitest";
import { eligibilityFor } from "@sperova/shared";
import { himalayasEligibility, normalizeHimalayasJob } from "./himalayas.js";
import { normalizeJobicyJob } from "./jobicy.js";

describe("himalayasEligibility", () => {
  it("treats no restrictions as worldwide", () => {
    expect(himalayasEligibility({ locationRestrictions: [], timezoneRestrictions: [] }).scope).toBe("worldwide");
  });

  it("maps listed country names to codes", () => {
    const e = himalayasEligibility({ locationRestrictions: ["Nigeria", "Ghana", "Kenya"], timezoneRestrictions: [] });
    expect(e).toMatchObject({ scope: "restricted", countries: ["GH", "KE", "NG"] });
    expect(eligibilityFor(e, "NG").verdict).toBe("eligible");
    expect(eligibilityFor(e, "IN").verdict).toBe("ineligible");
  });

  it("drops listed countries outside the allowed time zones", () => {
    const e = himalayasEligibility({ locationRestrictions: ["Nigeria", "India"], timezoneRestrictions: [5.5] });
    expect(e.countries).toEqual(["IN"]);
  });

  it("reads time-zone-only restrictions as the countries in those zones", () => {
    const e = himalayasEligibility({ locationRestrictions: [], timezoneRestrictions: [0, 1, 2] });
    expect(e.scope).toBe("restricted");
    expect(e.countries).toContain("NG");
    expect(e.countries).not.toContain("US");
  });
});

describe("normalizeHimalayasJob", () => {
  const base = {
    title: " AI Engineer ",
    companyName: "Acme",
    applicationLink: "https://himalayas.app/companies/acme/jobs/ai-engineer?utm_source=api",
    guid: "https://himalayas.app/companies/acme/jobs/ai-engineer",
    pubDate: 1796088476,
    expiryDate: 1801242631,
  };

  it("keeps the application link unchanged, as the API terms require", () => {
    expect(normalizeHimalayasJob(base).applyUrl).toBe(base.applicationLink);
  });

  it("keeps annual salaries and drops hourly ones", () => {
    const annual = normalizeHimalayasJob({ ...base, minSalary: 80000, maxSalary: 100000, currency: "USD", salaryPeriod: "annual" });
    expect(annual).toMatchObject({ salaryMin: 80000, salaryMax: 100000, salaryCurrency: "USD" });
    const hourly = normalizeHimalayasJob({ ...base, minSalary: 100, maxSalary: 120, currency: "USD", salaryPeriod: "hourly" });
    expect(hourly.salaryMin).toBeUndefined();
    expect(hourly.salaryCurrency).toBeUndefined();
  });

  it("does not set a currency without a salary", () => {
    expect(normalizeHimalayasJob({ ...base, currency: "USD", salaryPeriod: "annual" }).salaryCurrency).toBeUndefined();
  });

  it("maps dates, type and seniority", () => {
    const j = normalizeHimalayasJob({ ...base, employmentType: "Contractor", seniority: ["Mid-level"] });
    expect(j).toMatchObject({ title: "AI Engineer", employmentType: "contract", seniority: "mid", isRemote: true });
    expect(j.postedAt).toBe(new Date(1796088476000).toISOString());
    expect(j.expiresAt).toBe(new Date(1801242631000).toISOString());
  });
});

describe("normalizeJobicyJob", () => {
  it("maps the feed's fields and keeps the Jobicy listing as the apply link", () => {
    const j = normalizeJobicyJob({
      id: 168844,
      url: "https://jobicy.com/jobs/168844-staff-backend-engineer",
      jobTitle: "Staff Backend Engineer",
      companyName: "GitLab",
      jobType: ["Full-Time"],
      jobLevel: "Senior",
      jobGeo: "EMEA",
      jobDescription: "<p>Build things</p>",
      pubDate: "2026-12-13T12:12:06+00:00",
      expiryDate: "2027-01-12T23:59:59+00:00",
      salaryMin: 328000,
      salaryMax: 492000,
      salaryCurrency: "PLN",
      salaryPeriod: "yearly",
    });
    expect(j).toMatchObject({
      source: "jobicy",
      sourceJobId: "168844",
      applyUrl: "https://jobicy.com/jobs/168844-staff-backend-engineer",
      location: "EMEA",
      description: "Build things",
      employmentType: "full_time",
      seniority: "senior",
      salaryMin: 328000,
      salaryCurrency: "PLN",
      expiresAt: "2027-01-12T23:59:59+00:00",
    });
  });
});
