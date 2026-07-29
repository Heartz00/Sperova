import { describe, it, expect } from "vitest";
import { inferIsRemote } from "./remote.js";

describe("inferIsRemote", () => {
  it("detects remote in the title", () => {
    expect(inferIsRemote("Remote Customer Support Rep")).toBe(true);
  });

  it("detects remote in the location", () => {
    expect(inferIsRemote("Backend Engineer", "Remote - US")).toBe(true);
    expect(inferIsRemote("Backend Engineer", "Remote (Nigeria)")).toBe(true);
  });

  it("detects work-from-home phrasing", () => {
    expect(inferIsRemote("Sales Associate", "Work From Home")).toBe(true);
  });

  it("trusts a strong remote phrase in the description as a fallback", () => {
    expect(
      inferIsRemote(
        "Software Engineer",
        "Lagos, Nigeria",
        "This is a 100% remote position open to candidates anywhere."
      )
    ).toBe(true);
  });

  it("does not flag a weak, incidental mention of remote in the description", () => {
    expect(
      inferIsRemote(
        "Field Technician",
        "Austin, TX",
        "You'll occasionally support remote monitoring equipment on client sites."
      )
    ).toBe(false);
  });

  it("returns false for an ordinary on-site role", () => {
    expect(inferIsRemote("Warehouse Associate", "Dallas, TX")).toBe(false);
  });

  it("handles missing location and description", () => {
    expect(inferIsRemote("Accountant")).toBe(false);
  });
});
