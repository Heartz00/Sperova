import { describe, expect, it } from "vitest";
import { composeDigestMessage, type DigestSummary } from "./compose.js";

function summary(over: Partial<DigestSummary> = {}): DigestSummary {
  return {
    new_total: 0,
    verified_new: 0,
    by_category: { ai_ml: 0, data: 0, software: 0 },
    top: [],
    since: "2026-12-13T07:00:00Z",
    follow_ups_due: [],
    closing_soon: [],
    ...over,
  };
}

const job = (title: string, company: string | null, verified = true) => ({
  job_id: title,
  title,
  company,
  category: "data",
  verified,
  similarity: 0.8,
  expires_at: null,
});

const reminder = (title: string, extra: object = {}) => ({
  application_id: title,
  job_id: title,
  title,
  company: "Acme",
  ...extra,
});

describe("composeDigestMessage", () => {
  it("sends nothing when there is nothing new and nothing due", () => {
    expect(composeDigestMessage(summary())).toBeNull();
  });

  it("leads with verified jobs and names the top one", () => {
    const m = composeDigestMessage(
      summary({ new_total: 5, verified_new: 3, top: [job("Data Engineer", "Canonical")] }),
    );
    expect(m).toEqual({
      title: "3 new jobs verified open to you",
      body: "Top: Data Engineer at Canonical. 2 more partially verified.",
    });
  });

  it("uses singular forms", () => {
    const m = composeDigestMessage(summary({ new_total: 1, verified_new: 1, top: [job("ML Engineer", null)] }));
    expect(m?.title).toBe("1 new job verified open to you");
    expect(m?.body).toBe("Top: ML Engineer.");
  });

  it("falls back to partial matches when none are verified", () => {
    const m = composeDigestMessage(summary({ new_total: 2, top: [job("Backend Dev", "Acme", false)] }));
    expect(m?.title).toBe("2 new matches to check");
  });

  it("still sends tracker reminders on a day with no new jobs", () => {
    const m = composeDigestMessage(
      summary({
        follow_ups_due: [reminder("A"), reminder("B")],
        closing_soon: [reminder("Analyst", { deadline: "2026-12-16" })],
      }),
    );
    expect(m).toEqual({
      title: "Your job search today",
      body: "2 follow-ups due. Analyst at Acme closes 2026-12-16.",
    });
  });

  it("summarises several closing jobs instead of listing them", () => {
    const m = composeDigestMessage(
      summary({ closing_soon: [reminder("A", { deadline: "2026-12-15" }), reminder("B", { deadline: "2026-12-17" })] }),
    );
    expect(m?.body).toBe("2 saved jobs close this week.");
  });
});
