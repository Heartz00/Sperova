/** GET + parse JSON with retry/backoff (spec section 4.1: "retry/backoff" per adapter). */
export async function fetchJson<T>(url: string, init?: RequestInit, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw lastErr;
}

const HTML_ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&#39;": "'",
  "&quot;": '"',
  "&rsquo;": "'",
  "&lsquo;": "'",
  "&rdquo;": '"',
  "&ldquo;": '"',
  "&mdash;": "-",
  "&ndash;": "-",
};

/** Best-effort plain text from a job description that may be HTML. */
export function stripHtml(html: string): string {
  let text = html.replace(/<[^>]+>/g, " ");
  for (const [entity, replacement] of Object.entries(HTML_ENTITIES)) {
    text = text.split(entity).join(replacement);
  }
  return text.replace(/\s+/g, " ").trim();
}

/** Runs `fn` over `items` with at most `limit` in flight -- adapters iterate
 * dozens of company boards and shouldn't fire them all at once. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** capitalize-a-token fallback for sources that don't return a display name. */
export function humanizeToken(token: string): string {
  return token
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
