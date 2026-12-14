/**
 * Coarse job family from the title, for the app's category filter. Checked
 * in priority order: an "ML Data Engineer" is AI/ML, a "Data Engineer" is
 * Data, a "Python Developer" is Software. Titles outside these three
 * families (sales, design, ops...) get null -- they're still matchable,
 * just not filterable by category.
 */
export type JobCategory = "ai_ml" | "data" | "software";

const AI_ML =
  /\b(ai|a\.i\.|artificial intelligence|machine learning|ml|mlops|llm|llms|genai|generative|nlp|natural language|computer vision|deep learning|applied scientist|research scientist|prompt engineer)\b/i;

const DATA =
  /\b(data scientist|data science|data analyst|data analytics|data engineer(ing)?|analytics engineer|business intelligence|bi (developer|engineer|analyst)|quantitative analyst|statistician|data platform)\b/i;

const SOFTWARE =
  /\b(software|full[- ]?stack|back[- ]?end|front[- ]?end|web developer|web engineer|mobile (developer|engineer)|ios (developer|engineer)|android (developer|engineer)|react|react native|next\.?js|node\.?js|node|django|fastapi|flask|python (developer|engineer)|typescript|javascript|golang|go developer|java developer|ruby|rails|php|laravel|\.net|c#|programmer|developer|sde|swe)\b/i;

// "Developer" appears in non-engineering titles too.
const NOT_SOFTWARE = /\b(business develop(er|ment)|developer relations|real estate|sales|account (manager|executive)|recruiter)\b/i;

export function inferJobCategory(title: string): JobCategory | null {
  if (AI_ML.test(title)) return "ai_ml";
  if (DATA.test(title)) return "data";
  if (SOFTWARE.test(title) && !NOT_SOFTWARE.test(title)) return "software";
  return null;
}
