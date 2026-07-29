import { describe, it, expect } from "vitest";
import { parseSalaryString } from "./salary.js";

describe("parseSalaryString", () => {
  it("parses a plain dollar range", () => {
    expect(parseSalaryString("$80,000 - $100,000")).toEqual({
      min: 80000,
      max: 100000,
      currency: "USD",
    });
  });

  it("parses a k-suffixed range", () => {
    expect(parseSalaryString("$80k - $100k per year")).toEqual({
      min: 80000,
      max: 100000,
      currency: "USD",
    });
  });

  it("parses an en-dash range with a currency code", () => {
    expect(parseSalaryString("NGN 300,000 – 500,000 monthly")).toEqual({
      min: 300000,
      max: 500000,
      currency: "NGN",
    });
  });

  it("parses a naira symbol range", () => {
    expect(parseSalaryString("₦250,000 - ₦400,000")).toEqual({
      min: 250000,
      max: 400000,
      currency: "NGN",
    });
  });

  it("normalizes an out-of-order range", () => {
    expect(parseSalaryString("$100,000 - $80,000")).toEqual({
      min: 80000,
      max: 100000,
      currency: "USD",
    });
  });

  it("parses a single figure with a currency symbol as a floor", () => {
    expect(parseSalaryString("From £45,000")).toEqual({
      min: 45000,
      currency: "GBP",
    });
  });

  it("returns null for text with no salary information", () => {
    expect(parseSalaryString("Competitive salary, negotiable")).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(parseSalaryString("")).toBeNull();
    expect(parseSalaryString(undefined)).toBeNull();
    expect(parseSalaryString(null)).toBeNull();
  });

  it("does not treat a bare unqualified number as a salary", () => {
    expect(parseSalaryString("5 years experience required")).toBeNull();
  });
});
