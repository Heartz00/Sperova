import { describe, it, expect } from "vitest";
import { inferSeniority } from "./seniority.js";

describe("inferSeniority", () => {
  it("detects internships, including NYSC", () => {
    expect(inferSeniority("Software Engineering Intern")).toBe("intern");
    expect(inferSeniority("NYSC Corps Member - IT Department")).toBe("intern");
  });

  it("detects entry-level titles", () => {
    expect(inferSeniority("Junior Frontend Developer")).toBe("entry");
    expect(inferSeniority("Graduate Data Analyst")).toBe("entry");
    expect(inferSeniority("Entry-Level Accountant")).toBe("entry");
  });

  it("detects senior titles", () => {
    expect(inferSeniority("Senior Backend Engineer")).toBe("senior");
    expect(inferSeniority("Sr. Product Manager")).toBe("senior");
  });

  it("detects lead/principal/staff titles", () => {
    expect(inferSeniority("Lead Data Scientist")).toBe("lead");
    expect(inferSeniority("Principal Engineer")).toBe("lead");
    expect(inferSeniority("Staff Software Engineer")).toBe("lead");
  });

  it("detects executive titles", () => {
    expect(inferSeniority("Director of Engineering")).toBe("executive");
    expect(inferSeniority("VP of Sales")).toBe("executive");
    expect(inferSeniority("Chief Technology Officer")).toBe("executive");
  });

  it("returns undefined for an unremarkable title with no description", () => {
    expect(inferSeniority("Software Engineer")).toBeUndefined();
  });

  it("falls back to the description when the title is uninformative", () => {
    expect(
      inferSeniority("Software Engineer", "We're looking for a senior engineer to join our team.")
    ).toBe("senior");
  });

  it("prioritizes the title over a conflicting description", () => {
    expect(
      inferSeniority(
        "Senior Software Engineer",
        "This is a great opportunity for a junior candidate to grow."
      )
    ).toBe("senior");
  });
});
