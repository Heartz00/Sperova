// gte-small embeddings via Supabase's built-in Supabase.ai runtime (spec
// section 4.4: "runs FREE inside Supabase Edge Functions, no API cost").
// Used for both job descriptions and user profiles -- same model, same
// vector space, so cosine similarity between the two is meaningful.
//
// Request:  POST { texts: string[] }  (up to MAX_BATCH per call)
// Response: { embeddings: number[][] }  (384-dim, matches jobs/profiles.embedding)

const MAX_BATCH = 100;
const MAX_TEXT_LENGTH = 8000; // gte-small's effective context is small; longer input just wastes compute

const model = new Supabase.ai.Session("gte-small");

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  let body: { texts?: unknown };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400 });
  }

  const { texts } = body;
  if (!Array.isArray(texts) || texts.some((t) => typeof t !== "string")) {
    return new Response(JSON.stringify({ error: "Expected { texts: string[] }" }), { status: 400 });
  }
  if (texts.length === 0) {
    return new Response(JSON.stringify({ embeddings: [] }), { headers: { "Content-Type": "application/json" } });
  }
  if (texts.length > MAX_BATCH) {
    return new Response(JSON.stringify({ error: `Batch too large -- max ${MAX_BATCH} texts per call` }), { status: 400 });
  }

  try {
    const embeddings = await Promise.all(
      (texts as string[]).map((text) =>
        model.run(text.slice(0, MAX_TEXT_LENGTH), { mean_pool: true, normalize: true }) as Promise<number[]>
      )
    );
    return new Response(JSON.stringify({ embeddings }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), { status: 500 });
  }
});
