// Resume parsing (spec section 5). Runs with the CALLER's own JWT (not
// service role) so Storage RLS naturally restricts a user to parsing only
// their own uploaded file -- no server-side auth check needed beyond that.
//
// PDF only for this pass: Gemini reads PDFs directly as multimodal input,
// so no separate text-extraction library is needed. DOCX would need either
// a Deno-compatible extraction library or server-side conversion -- deferred.
//
// Request:  POST { storagePath: string }  (path within the "resumes" bucket)
// Response: { parsed: ParsedResume } | { error: string }

interface ParsedResume {
  fullName: string | null;
  headline: string | null;
  location: string | null;
  country: string | null;
  seniority: "intern" | "entry" | "mid" | "senior" | "lead" | "executive" | null;
  targetRoles: string[];
  skills: string[];
  experience: { title: string; company: string; startDate: string | null; endDate: string | null; description: string }[];
  education: { institution: string; degree: string | null; field: string | null; endDate: string | null }[];
  workAuth: string | null;
  confidenceFlags: string[];
}

const SYSTEM_PROMPT = `You extract structured profile data from a resume/CV PDF for a job-seeker app. Respond with strict JSON only, no markdown, matching exactly this shape:
{
  "fullName": string | null,
  "headline": string | null (their most recent or current job title),
  "location": string | null (city/region as stated),
  "country": string | null,
  "seniority": one of "intern","entry","mid","senior","lead","executive", or null if unclear,
  "targetRoles": string[] (roles this person is likely qualified for/seeking, inferred from their experience),
  "skills": string[] (technical and professional skills, canonical short names),
  "experience": [{ "title": string, "company": string, "startDate": string|null, "endDate": string|null (or "Present"), "description": string }],
  "education": [{ "institution": string, "degree": string|null, "field": string|null, "endDate": string|null }],
  "workAuth": string | null (only if EXPLICITLY stated in the document, e.g. "US Citizen", "Requires visa sponsorship", "NYSC completed" -- never guess),
  "confidenceFlags": string[] (field names you were not confident about, e.g. "seniority", "country")
}

CRITICAL PRIVACY RULE: Never include any government-issued ID number in your output under any field, even if one appears in the document -- no SSN, NIN, Aadhaar, BVN, passport number, national ID number, or similar. Omit them entirely; do not even partially include them.`;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return new Response(JSON.stringify({ error: "Missing Authorization header" }), { status: 401 });
  }

  let body: { storagePath?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400 });
  }
  const storagePath = body.storagePath;
  if (typeof storagePath !== "string" || !storagePath) {
    return new Response(JSON.stringify({ error: "Expected { storagePath: string }" }), { status: 400 });
  }

  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!geminiKey) {
    return new Response(JSON.stringify({ error: "GEMINI_API_KEY not configured" }), { status: 500 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

  // Forwards the caller's own JWT -- Storage RLS (resumes_bucket_select_own)
  // is what actually enforces "only your own file," not this function.
  const downloadRes = await fetch(
    `${supabaseUrl}/storage/v1/object/resumes/${storagePath}`,
    { headers: { Authorization: authHeader, apikey: supabaseAnonKey } }
  );
  if (!downloadRes.ok) {
    return new Response(
      JSON.stringify({ error: `Could not read resumes/${storagePath}: HTTP ${downloadRes.status}` }),
      { status: downloadRes.status === 404 ? 404 : 502 }
    );
  }
  const fileBytes = new Uint8Array(await downloadRes.arrayBuffer());
  const base64 = btoa(String.fromCharCode(...fileBytes));

  const geminiBody = {
    contents: [
      {
        parts: [
          { inline_data: { mime_type: "application/pdf", data: base64 } },
          { text: "Extract this resume into the specified JSON structure." },
        ],
      },
    ],
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  };

  const model = Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest";
  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(geminiBody) }
  );
  if (!geminiRes.ok) {
    const errText = await geminiRes.text();
    return new Response(JSON.stringify({ error: `Gemini ${geminiRes.status}: ${errText.slice(0, 300)}` }), { status: 502 });
  }

  const geminiData = await geminiRes.json();
  const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    return new Response(JSON.stringify({ error: "Gemini response missing text" }), { status: 502 });
  }

  let parsed: ParsedResume;
  try {
    parsed = JSON.parse(text);
  } catch {
    return new Response(JSON.stringify({ error: "Gemini returned non-JSON output" }), { status: 502 });
  }

  // Defense in depth on top of the prompt instruction: strip anything that
  // looks like a long digit-heavy ID number from every string field.
  const idLike = /\b(?=(?:\D*\d){6,})[\dA-Z-]{6,}\b/g;
  const redact = (value: unknown): unknown => {
    if (typeof value === "string") return value.replace(idLike, "[redacted]");
    if (Array.isArray(value)) return value.map(redact);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
    }
    return value;
  };

  return new Response(JSON.stringify({ parsed: redact(parsed) }), { headers: { "Content-Type": "application/json" } });
});
