// Scam Checker (design spec section C.7): paste a suspicious job offer or
// recruiter message, get a verdict with plain-language reasons. Usable
// without a signed-in user -- the mobile client calls this with only the
// anon key, which is enough to pass the functions gateway's default JWT
// check. No per-user identity is needed or read here.
//
// Reuses the same fraud-signal framing already verified in production for
// job ingestion (services/ingestion/src/lib/llm.ts's classifyScamPattern),
// adapted for a three-tier verdict and free-text input that may be a raw
// WhatsApp/DM message rather than a formal job description.
//
// Request:  POST { text: string }
// Response: { verdict: "likely_scam" | "caution" | "looks_legitimate", reasons: string[] } | { error: string }

const MAX_INPUT_CHARS = 4000;

const SYSTEM_PROMPT = `You are a job-offer fraud classifier for a job-seeker safety app used in Nigeria, India, and the USA. The user will paste a message, job posting, or recruiter chat they received and are unsure about. Classify it into exactly one of three verdicts:
- "likely_scam": clear fraud signals (upfront payment/fee requests, requests for bank details/ID before hiring, WhatsApp/Telegram-only contact with no corporate channel, unrealistic pay for minimal effort, high-pressure urgency, offer with no interview).
- "caution": some concerning signals but not conclusive (vague company details, generic language, can't verify domain/contact).
- "looks_legitimate": no notable red flags.

Respond with strict JSON only, no markdown: {"verdict": "likely_scam"|"caution"|"looks_legitimate", "reasons": string[]}. "reasons" must be short, specific, plain-language sentences a worried job seeker would understand -- state the actual signal found, e.g. "Asks for a refundable ₦5,000 processing fee before you can start" or "Contact is a personal Gmail address, not a company domain". If looks_legitimate, reasons should briefly say what looked fine (e.g. "Company domain matches the apply link", "No payment requested"). Never return an empty reasons array.`;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  let body: { text?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400 });
  }

  const text = body.text;
  if (typeof text !== "string" || !text.trim()) {
    return new Response(JSON.stringify({ error: "Expected { text: string }" }), { status: 400 });
  }

  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!geminiKey) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY not configured" }), { status: 500 });
  }

  const geminiBody = {
    contents: [{ parts: [{ text: text.slice(0, MAX_INPUT_CHARS) }] }],
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  };

  const model = Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest";
  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(geminiBody) },
  );
  if (!geminiRes.ok) {
    const errText = await geminiRes.text();
    return new Response(JSON.stringify({ error: `Gemini ${geminiRes.status}: ${errText.slice(0, 300)}` }), { status: 502 });
  }

  const geminiData = await geminiRes.json();
  const responseText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!responseText) {
    return new Response(JSON.stringify({ error: "Gemini response missing text" }), { status: 502 });
  }

  let parsed: { verdict?: unknown; reasons?: unknown };
  try {
    parsed = JSON.parse(responseText);
  } catch {
    return new Response(JSON.stringify({ error: "Gemini returned non-JSON output" }), { status: 502 });
  }

  const verdict = parsed.verdict;
  if (verdict !== "likely_scam" && verdict !== "caution" && verdict !== "looks_legitimate") {
    return new Response(JSON.stringify({ error: "Gemini returned an unexpected verdict" }), { status: 502 });
  }
  const reasons = Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [];

  return new Response(JSON.stringify({ verdict, reasons }), { headers: { "Content-Type": "application/json" } });
});
