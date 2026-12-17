// The hourly digest job. For every user whose local clock has reached their
// digest hour (8am by default) and who has no digest for today yet:
//   1. build the digest (build_digest RPC) and claim today's daily_digests
//      row -- the unique (user_id, digest_date) key means overlapping runs
//      can't double-send;
//   2. push it to each of the user's devices through Expo;
//   3. on a later run, check Expo's push receipts and forget devices that
//      are no longer registered.
// The digest row is written even when nothing is pushed (no devices, nothing
// new) because the app's Digest screen reads it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { composeDigestMessage, type DigestSummary } from "./compose.js";
import {
  getPushReceipts,
  isDeviceGone,
  sendPushMessages,
  type ExpoPushOptions,
  type PushMessage,
} from "./expo-push.js";

/** Android notification channel; the app creates it with the same id. */
export const DIGEST_CHANNEL_ID = "daily-digest";
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
const RECEIPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface DueUser {
  user_id: string;
  local_date: string;
  timezone: string;
  since: string;
}

interface StoredTicket {
  id: string;
  token: string;
}

export interface DigestRunResult {
  due: number;
  sent: number;
  nothingNew: number;
  noDevices: number;
  failed: number;
  tokensRemoved: number;
  receiptsChecked: number;
  receiptErrors: number;
}

export interface DigestRunOptions {
  now?: Date;
  push?: ExpoPushOptions;
  log?: (msg: string) => void;
  /** Restrict the run to these users (tests use this to stay off real accounts). */
  onlyUserIds?: string[];
}

export async function sendDueDigests(admin: SupabaseClient, opts: DigestRunOptions = {}): Promise<DigestRunResult> {
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const result: DigestRunResult = {
    due: 0,
    sent: 0,
    nothingNew: 0,
    noDevices: 0,
    failed: 0,
    tokensRemoved: 0,
    receiptsChecked: 0,
    receiptErrors: 0,
  };

  // Receipts first: they belong to earlier runs and don't depend on this one.
  await checkReceipts(admin, now, opts, result, log);

  const { data: due, error: dueError } = await admin.rpc("users_due_for_digest", { p_now: now.toISOString() });
  if (dueError) throw new Error(`users_due_for_digest: ${dueError.message}`);
  const dueUsers = ((due ?? []) as DueUser[]).filter((u) => !opts.onlyUserIds || opts.onlyUserIds.includes(u.user_id));
  result.due = dueUsers.length;

  const outgoing: { digestId: string; userId: string; messages: PushMessage[] }[] = [];

  for (const u of dueUsers) {
    const { data: summary, error: buildError } = await admin.rpc("build_digest", {
      p_user_id: u.user_id,
      p_since: u.since,
      p_today: u.local_date,
      p_limit: 5,
    });
    if (buildError) {
      log(`build_digest failed for a user: ${buildError.message}`);
      result.failed++;
      continue;
    }

    const message = composeDigestMessage(summary as DigestSummary);
    const { data: tokens, error: tokenError } = await admin
      .from("push_tokens")
      .select("token")
      .eq("user_id", u.user_id);
    if (tokenError) throw new Error(`push_tokens: ${tokenError.message}`);

    const status = !message ? "nothing_new" : (tokens ?? []).length === 0 ? "no_devices" : "pending";

    const { data: claimed, error: claimError } = await admin
      .from("daily_digests")
      .upsert(
        { user_id: u.user_id, digest_date: u.local_date, since: u.since, summary, push_status: status },
        { onConflict: "user_id,digest_date", ignoreDuplicates: true },
      )
      .select("id");
    if (claimError) throw new Error(`daily_digests: ${claimError.message}`);
    if (!claimed || claimed.length === 0) continue; // another run already has it

    if (status === "nothing_new") {
      result.nothingNew++;
      continue;
    }
    if (status === "no_devices") {
      result.noDevices++;
      continue;
    }

    outgoing.push({
      digestId: claimed[0]!.id as string,
      userId: u.user_id,
      messages: (tokens ?? []).map((t) => ({
        to: t.token as string,
        title: message!.title,
        body: message!.body,
        data: { url: "/digest", digestDate: u.local_date },
        sound: "default",
        channelId: DIGEST_CHANNEL_ID,
        priority: "high",
        // A morning digest is stale by evening; don't deliver it then.
        ttl: 8 * 60 * 60,
      })),
    });
  }

  if (outgoing.length === 0) return result;

  const allMessages = outgoing.flatMap((o) => o.messages);
  let tickets;
  try {
    tickets = await sendPushMessages(allMessages, opts.push);
  } catch (err) {
    // Nothing was confirmed sent: release the claims so the next hourly run
    // (still inside the user's 3-hour window) retries.
    log(`push send failed: ${(err as Error).message}`);
    await admin
      .from("daily_digests")
      .delete()
      .in(
        "id",
        outgoing.map((o) => o.digestId),
      );
    result.failed += outgoing.length;
    return result;
  }

  let offset = 0;
  const goneTokens: string[] = [];
  for (const o of outgoing) {
    const mine = tickets.slice(offset, offset + o.messages.length);
    const stored: StoredTicket[] = [];
    mine.forEach((t, i) => {
      const token = o.messages[i]!.to;
      if (t.status === "ok") stored.push({ id: t.id, token });
      else if (isDeviceGone(t)) goneTokens.push(token);
      else log(`push ticket error: ${t.message}`);
    });
    offset += o.messages.length;

    const pushStatus = stored.length === 0 ? "failed" : stored.length === mine.length ? "sent" : "partial";
    await admin.from("daily_digests").update({ push_status: pushStatus, push_tickets: stored }).eq("id", o.digestId);

    if (stored.length > 0) {
      result.sent++;
      await admin.from("notifications_log").insert({
        user_id: o.userId,
        kind: "daily_digest",
        payload: { title: o.messages[0]!.title, body: o.messages[0]!.body, devices: stored.length },
      });
    } else {
      result.failed++;
    }
  }

  result.tokensRemoved += await removeTokens(admin, goneTokens);
  return result;
}

async function checkReceipts(
  admin: SupabaseClient,
  now: Date,
  opts: DigestRunOptions,
  result: DigestRunResult,
  log: (msg: string) => void,
) {
  let query = admin
    .from("daily_digests")
    .select("id, push_tickets")
    .is("receipts_checked_at", null)
    .neq("push_tickets", "[]")
    .lt("created_at", new Date(now.getTime() - RECEIPT_DELAY_MS).toISOString())
    .gt("created_at", new Date(now.getTime() - RECEIPT_MAX_AGE_MS).toISOString());
  if (opts.onlyUserIds) query = query.in("user_id", opts.onlyUserIds);
  const { data: rows, error } = await query;
  if (error) throw new Error(`daily_digests receipts: ${error.message}`);
  if (!rows || rows.length === 0) return;

  const tickets = rows.flatMap((r) => r.push_tickets as StoredTicket[]);
  const receipts = await getPushReceipts(
    tickets.map((t) => t.id),
    opts.push,
  );

  const goneTokens: string[] = [];
  for (const t of tickets) {
    const r = receipts[t.id];
    if (!r) continue;
    result.receiptsChecked++;
    if (r.status === "error") {
      result.receiptErrors++;
      if (isDeviceGone(r)) goneTokens.push(t.token);
      else log(`push receipt error: ${r.details?.error ?? r.message}`);
    }
  }

  await admin
    .from("daily_digests")
    .update({ receipts_checked_at: now.toISOString() })
    .in(
      "id",
      rows.map((r) => r.id),
    );
  result.tokensRemoved += await removeTokens(admin, goneTokens);
}

async function removeTokens(admin: SupabaseClient, tokens: string[]): Promise<number> {
  if (tokens.length === 0) return 0;
  const { error } = await admin.from("push_tokens").delete().in("token", tokens);
  if (error) throw new Error(`push_tokens delete: ${error.message}`);
  return tokens.length;
}
