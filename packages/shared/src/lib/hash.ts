/**
 * SHA-256 hex digest via Web Crypto, so this works unmodified in both the
 * Node ingestion pipeline and Deno Edge Functions (no node:crypto import).
 */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hashDescription(description: string): Promise<string> {
  return sha256Hex(description.trim().replace(/\s+/g, " "));
}
