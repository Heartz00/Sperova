/**
 * Minimal Gemini Flash wrapper for the trust-scoring scam classifier (spec
 * section 4.2). This is deliberately NOT the shared, budget-enforced,
 * cache-backed `llm` Edge Function described in spec section 4.4 -- that
 * function lives in Supabase Edge Functions (Deno) and doesn't exist yet.
 * Trust scoring runs in the Node ingestion pipeline and calls Gemini
 * directly with its own timeout/fallback. Resume parsing, ranking, and
 * skill extraction should route through the real shared wrapper once it's
 * built; consolidate this behind it then rather than duplicating budget
 * logic here. See docs/DECISIONS.md.
 */

export interface ScamVerdict {
  isScam: boolean;
  reasons: string[];
}

const SYSTEM_PROMPT = `You are a job-posting fraud classifier for a job-seeker safety app. Given a job description, determine whether it shows signs of being a scam or fraudulent posting. Signs include: requests for upfront payment or fees, requests for bank details/ID/SSN before hiring, contact only via WhatsApp/Telegram with no corporate channel, unrealistic pay for minimal effort, high-pressure urgency language, or other classic job-scam red flags. Respond with strict JSON only, no markdown: {"isScam": boolean, "reasons": string[]}. "reasons" should be short, specific, plain-language phrases a job seeker would understand (e.g. "Asks for a refundable deposit before starting"). If nothing suspicious, return {"isScam": false, "reasons": []}.`;

/** Returns null (never throws) when the classifier is unavailable or fails -- callers fall back to the heuristic-only score. */
export async function classifyScamPattern(description: string): Promise<ScamVerdict | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL ?? "gemini-flash-latest";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const body = {
    contents: [{ parts: [{ text: description.slice(0, 6000) }] }],
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini response missing text");

    const parsed = JSON.parse(text) as { isScam?: unknown; reasons?: unknown };
    if (typeof parsed.isScam !== "boolean") throw new Error("Gemini response missing isScam boolean");

    return { isScam: parsed.isScam, reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [] };
  } catch (err) {
    console.warn(`Scam classifier call failed, falling back to heuristic score: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}
