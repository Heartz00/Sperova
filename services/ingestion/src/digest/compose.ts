// Turns a build_digest() summary into the push notification text. Pure, so
// the wording rules are unit-tested without a database or Expo.

export interface DigestJob {
  job_id: string;
  title: string;
  company: string | null;
  category: string | null;
  verified: boolean;
  similarity: number;
  expires_at: string | null;
}

export interface DigestReminder {
  application_id: string;
  job_id: string;
  title: string;
  company: string | null;
  follow_up_on?: string;
  deadline?: string;
}

export interface DigestSummary {
  new_total: number;
  verified_new: number;
  by_category: { ai_ml: number; data: number; software: number };
  top: DigestJob[];
  since: string;
  follow_ups_due: DigestReminder[];
  closing_soon: DigestReminder[];
}

export interface DigestMessage {
  title: string;
  body: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function jobLabel(job: { title: string; company: string | null }): string {
  return job.company ? `${job.title} at ${job.company}` : job.title;
}

/**
 * The notification for a digest, or null when there's nothing worth waking
 * a phone for (no new matches and no tracker reminders) -- the digest is
 * still stored and shown in-app.
 */
export function composeDigestMessage(s: DigestSummary): DigestMessage | null {
  const reminders = s.follow_ups_due.length + s.closing_soon.length;
  if (s.new_total === 0 && reminders === 0) return null;

  let title: string;
  if (s.verified_new > 0) {
    title = `${plural(s.verified_new, "new job")} verified open to you`;
  } else if (s.new_total > 0) {
    title = `${plural(s.new_total, "new match", "new matches")} to check`;
  } else {
    title = "Your job search today";
  }

  const lines: string[] = [];
  const top = s.top[0];
  if (top) lines.push(`Top: ${jobLabel(top)}.`);
  if (s.verified_new > 0 && s.new_total > s.verified_new) {
    lines.push(`${s.new_total - s.verified_new} more partially verified.`);
  }
  if (s.follow_ups_due.length > 0) {
    lines.push(`${plural(s.follow_ups_due.length, "follow-up")} due.`);
  }
  if (s.closing_soon.length > 0) {
    const first = s.closing_soon[0]!;
    lines.push(
      s.closing_soon.length === 1
        ? `${jobLabel(first)} closes ${first.deadline}.`
        : `${plural(s.closing_soon.length, "saved job")} close this week.`,
    );
  }

  return { title, body: lines.join(" ") };
}
