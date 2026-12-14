import { describe, it, expect } from "vitest";
import { eligibilityFor, inferRemoteEligibility } from "./eligibility.js";
import { findCountries, resolveCountryCode } from "./geo.js";

const remote = (location: string, description = "") => inferRemoteEligibility({ isRemote: true, location, description });
const verdictFor = (location: string, description: string, country: string) =>
  eligibilityFor(remote(location, description), country).verdict;

describe("findCountries", () => {
  it("does not read the English word 'us' as the United States", () => {
    expect(findCountries("Come join us, we hire everywhere")).toEqual([]);
    expect(findCountries("Remote - US").map((c) => c.code)).toEqual(["US"]);
  });

  it("does not mistake US states for the countries in their names", () => {
    expect(findCountries("Albuquerque, New Mexico").map((c) => c.code)).toEqual(["US"]);
    expect(findCountries("Sydney, New South Wales").map((c) => c.code)).toEqual(["AU"]);
  });

  it("reads US cities, states and state codes as the US", () => {
    for (const loc of ["San Francisco", "Remote - California", "Nashville, TN", "Remote - SF Bay Area", "Washington, DC"]) {
      expect(findCountries(loc).map((c) => c.code)).toEqual(["US"]);
    }
  });

  it("reads other tech hubs", () => {
    expect(findCountries("Lagos").map((c) => c.code)).toEqual(["NG"]);
    expect(findCountries("Bengaluru").map((c) => c.code)).toEqual(["IN"]);
    expect(findCountries("Canada - Remote (ON, AB, BC, or NS Only)").map((c) => c.code)).toEqual(["CA"]);
  });
});

describe("resolveCountryCode", () => {
  it("resolves the free-text answers onboarding collects", () => {
    expect(resolveCountryCode("Nigeria")).toBe("NG");
    expect(resolveCountryCode("Lagos, Nigeria")).toBe("NG");
    expect(resolveCountryCode("ng")).toBe("NG");
    expect(resolveCountryCode("india")).toBe("IN");
    expect(resolveCountryCode("USA")).toBe("US");
    expect(resolveCountryCode("Atlantis")).toBeNull();
    expect(resolveCountryCode(null)).toBeNull();
  });
});

describe("inferRemoteEligibility", () => {
  it("treats worldwide locations as open to everyone", () => {
    expect(remote("Worldwide").scope).toBe("worldwide");
    expect(remote("Anywhere in the World").scope).toBe("worldwide");
    expect(remote("🌏 Worldwide").scope).toBe("worldwide");
  });

  it("restricts to the countries a location names", () => {
    const e = remote("USA, Canada");
    expect(e.scope).toBe("restricted");
    expect(e.countries).toEqual(["CA", "US"]);
    expect(remote("Remote - US").countries).toEqual(["US"]);
    expect(remote("Remote (Nigeria)").countries).toEqual(["NG"]);
  });

  it("handles real location strings from the job sources", () => {
    expect(remote("San Francisco, CA, New York, NY, Portland, OR, or Remote within Canada or United States").countries).toEqual(["CA", "US"]);
    expect(remote("Remote, Global").scope).toBe("worldwide");
    expect(remote("Northern America, LATAM, Europe, APAC").countries).not.toContain("NG");
    expect(remote("Americas, Europe, Israel").countries).not.toContain("NG");
    expect(remote(" -REMOTE, USA-").countries).toEqual(["US"]);
    expect(remote("Remote - CA").countries).toEqual(["US"]);
    expect(remote("Remote - OR").countries).toEqual(["US"]);
  });

  it("reads the hiring country from the title when the location is bare", () => {
    const e = inferRemoteEligibility({ isRemote: true, title: "Strategic Account Executive, France", location: "Remote" });
    expect(e).toMatchObject({ scope: "restricted", countries: ["FR"] });
    expect(inferRemoteEligibility({ isRemote: true, title: "Senior Engineer (Africa)", location: "Remote" }).countries).toContain("NG");
  });

  it("reads AMER in a title as the Americas, even when the location says Global", () => {
    const e = inferRemoteEligibility({ isRemote: true, title: "Postgres Engineer (AMER)", location: "Remote, Global" });
    expect(e.scope).toBe("restricted");
    expect(e.countries).toContain("US");
    expect(e.countries).not.toContain("NG");
  });

  it("falls back to the source's country field for a bare Remote location", () => {
    const e = inferRemoteEligibility({ isRemote: true, location: "Remote", country: "United States", description: "" });
    expect(e).toMatchObject({ scope: "restricted", countries: ["US"], evidence: "Listed under United States" });
    expect(inferRemoteEligibility({ isRemote: true, location: "Remote", country: "European Union" }).countries).toContain("DE");
  });

  it("prefers the posting's own words over the country field", () => {
    const e = inferRemoteEligibility({ isRemote: true, location: "Remote", country: "US", description: "We hire globally." });
    expect(e.scope).toBe("worldwide");
  });

  it("does not treat 'anywhere in <country>' as worldwide", () => {
    expect(remote("Anywhere in the US").scope).toBe("restricted");
  });

  it("expands regions to their countries", () => {
    expect(remote("EMEA").countries).toContain("NG");
    expect(remote("Africa").countries).toContain("KE");
    expect(remote("Americas").countries).not.toContain("NG");
  });

  it("does not read South Africa as the whole continent", () => {
    expect(remote("South Africa").countries).toEqual(["ZA"]);
  });

  it("finds a restriction in the description when the location is bare", () => {
    const e = remote("Remote", "We are a remote-first team. Candidates must be based in the United States. We offer great benefits.");
    expect(e.scope).toBe("restricted");
    expect(e.countries).toEqual(["US"]);
    expect(e.evidence).toBe("Candidates must be based in the United States.");
  });

  it("catches work-authorization restrictions", () => {
    expect(remote("Remote", "You must be authorized to work in the US without sponsorship.").countries).toEqual(["US"]);
  });

  it("lets a description restriction override a worldwide location", () => {
    expect(remote("Worldwide", "Note: we can only hire residents of the UK and Ireland at this time.").countries).toEqual(["GB", "IE"]);
  });

  it("finds worldwide hiring in the description", () => {
    const e = remote("Remote", "We are a fully distributed team and hire globally. Join us!");
    expect(e.scope).toBe("worldwide");
  });

  it("does not mistake a work-from-anywhere perk for worldwide hiring", () => {
    expect(remote("Remote", "You can work fully remote from anywhere in the world for 1 month each year.").scope).toBe("unknown");
    expect(remote("Remote", "We build connection across the team, regardless of location.").scope).toBe("unknown");
  });

  it("reads 'work from anywhere in <country>' as a restriction", () => {
    expect(remote("Remote", "100% Remote Work - Work from anywhere in the Philippines.").countries).toEqual(["PH"]);
  });

  it("ignores country mentions that are not restrictions", () => {
    expect(remote("Remote", "Our offices are in London and New York. We value ownership.").scope).toBe("unknown");
  });

  it("reports unknown when nothing is said", () => {
    expect(remote("Remote", "Build great software with us.").scope).toBe("unknown");
    expect(remote("", "").scope).toBe("unknown");
  });

  it("records the country of on-site roles", () => {
    const e = inferRemoteEligibility({ isRemote: false, location: "Lagos, Nigeria" });
    expect(e.scope).toBe("onsite");
    expect(e.countries).toEqual(["NG"]);
  });
});

describe("eligibilityFor", () => {
  it("answers for a Nigeria-based job seeker", () => {
    expect(verdictFor("Worldwide", "", "NG")).toBe("eligible");
    expect(verdictFor("EMEA", "", "NG")).toBe("eligible");
    expect(verdictFor("Remote - Africa", "", "NG")).toBe("eligible");
    expect(verdictFor("USA Only", "", "NG")).toBe("ineligible");
    expect(verdictFor("Remote", "Must reside in Canada.", "NG")).toBe("ineligible");
    expect(verdictFor("Remote", "Great team.", "NG")).toBe("unconfirmed");
  });

  it("answers for India and the US too", () => {
    expect(verdictFor("APAC", "", "IN")).toBe("eligible");
    expect(verdictFor("USA Only", "", "US")).toBe("eligible");
  });

  it("flags on-site roles abroad as needing relocation", () => {
    const e = inferRemoteEligibility({ isRemote: false, location: "Berlin, Germany" });
    expect(eligibilityFor(e, "NG")).toEqual({ verdict: "ineligible", detail: "On-site in Germany -- would mean relocating." });
  });

  it("is unconfirmed without a user country", () => {
    expect(eligibilityFor(remote("Worldwide"), null).verdict).toBe("unconfirmed");
  });
});
