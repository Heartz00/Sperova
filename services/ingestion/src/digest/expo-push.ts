// Minimal client for the Expo Push Service
// (https://docs.expo.dev/push-notifications/sending-notifications/):
// send in batches of up to 100, then check receipts on a later run.

const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const MAX_PER_REQUEST = 100;
const MAX_RECEIPT_IDS = 1000;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: "default";
  channelId?: string;
  priority?: "default" | "normal" | "high";
  ttl?: number;
}

export type PushTicket =
  | { status: "ok"; id: string }
  | { status: "error"; message: string; details?: { error?: string } };

export type PushReceipt = { status: "ok" } | { status: "error"; message: string; details?: { error?: string } };

export interface ExpoPushOptions {
  /** Only needed if "enhanced push security" is turned on in the Expo dashboard. */
  accessToken?: string;
  fetchImpl?: typeof fetch;
  /** Retries for 429 / 5xx, with exponential backoff. */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function postJson(url: string, body: unknown, opts: ExpoPushOptions): Promise<unknown> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const maxRetries = opts.maxRetries ?? 3;
  const headers: Record<string, string> = {
    accept: "application/json",
    "accept-encoding": "gzip, deflate",
    "content-type": "application/json",
  };
  if (opts.accessToken) headers.authorization = `Bearer ${opts.accessToken}`;

  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body) });
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= maxRetries) {
      const text = await res.text().catch(() => "");
      throw new Error(`Expo push ${url} failed: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    await sleep(1000 * 2 ** attempt);
  }
}

/** Sends messages; returns one ticket per message, in the same order. */
export async function sendPushMessages(messages: PushMessage[], opts: ExpoPushOptions = {}): Promise<PushTicket[]> {
  const tickets: PushTicket[] = [];
  for (const batch of chunk(messages, MAX_PER_REQUEST)) {
    const json = (await postJson(SEND_URL, batch, opts)) as { data?: PushTicket[] | PushTicket; errors?: unknown };
    const data = Array.isArray(json.data) ? json.data : json.data ? [json.data] : [];
    if (data.length !== batch.length) {
      throw new Error(`Expo push returned ${data.length} tickets for ${batch.length} messages: ${JSON.stringify(json.errors ?? json)}`);
    }
    tickets.push(...data);
  }
  return tickets;
}

/** Receipts by ticket id. Ids Expo has no receipt for (yet) are absent. */
export async function getPushReceipts(ids: string[], opts: ExpoPushOptions = {}): Promise<Record<string, PushReceipt>> {
  const out: Record<string, PushReceipt> = {};
  for (const batch of chunk(ids, MAX_RECEIPT_IDS)) {
    const json = (await postJson(RECEIPTS_URL, { ids: batch }, opts)) as { data?: Record<string, PushReceipt> };
    Object.assign(out, json.data ?? {});
  }
  return out;
}

export function isDeviceGone(r: PushTicket | PushReceipt): boolean {
  return r.status === "error" && r.details?.error === "DeviceNotRegistered";
}
