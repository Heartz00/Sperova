import { describe, it, expect } from "vitest";
import { inferJobCategory } from "./category.js";

describe("inferJobCategory", () => {
  it.each([
    ["Machine Learning Engineer", "ai_ml"],
    ["Senior AI Engineer", "ai_ml"],
    ["Generative AI Engineer", "ai_ml"],
    ["LLM Engineer", "ai_ml"],
    ["NLP Engineer", "ai_ml"],
    ["Computer Vision Engineer", "ai_ml"],
    ["MLOps Engineer", "ai_ml"],
    ["ML Data Engineer", "ai_ml"],
    ["Data Scientist", "data"],
    ["Data Analyst (Python)", "data"],
    ["Senior Data Engineer", "data"],
    ["Business Intelligence Developer", "data"],
    ["BI Developer", "data"],
    ["Full-Stack Developer", "software"],
    ["Fullstack Engineer", "software"],
    ["Backend Developer (Django/FastAPI)", "software"],
    ["Frontend Engineer, React", "software"],
    ["Next.js Developer", "software"],
    ["Node.js Developer", "software"],
    ["Python Developer", "software"],
    ["Software Engineer II", "software"],
  ])("%s -> %s", (title, expected) => {
    expect(inferJobCategory(title)).toBe(expected);
  });

  it.each(["Business Developer", "Account Executive", "Product Designer", "Customer Support Specialist", "Email Marketing Manager"])(
    "%s -> null",
    (title) => {
      expect(inferJobCategory(title)).toBeNull();
    },
  );
});
