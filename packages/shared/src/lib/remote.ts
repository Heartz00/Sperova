const LOCATION_OR_TITLE_REMOTE = /\bremote\b|\bwork\s+from\s+home\b|\bwfh\b/i;
const STRONG_DESCRIPTION_REMOTE =
  /\b(100%\s+remote|fully\s+remote|remote[- ]first|remote[- ]only|work\s+from\s+anywhere)\b/i;

/**
 * Regex heuristic (spec section 4.1, normalize stage -- no LLM). Title and
 * location are trusted directly; the description is only trusted for
 * unambiguous phrases, since a single loose mention of "remote" deep in a
 * job description is a weak signal on its own.
 */
export function inferIsRemote(
  title: string,
  location?: string,
  description?: string
): boolean {
  if (LOCATION_OR_TITLE_REMOTE.test(title)) return true;
  if (location && LOCATION_OR_TITLE_REMOTE.test(location)) return true;
  if (description && STRONG_DESCRIPTION_REMOTE.test(description)) return true;
  return false;
}
