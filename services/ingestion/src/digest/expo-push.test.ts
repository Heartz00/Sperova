import { describe, expect, it } from "vitest";
import { getPushReceipts, isDeviceGone, sendPushMessages, type PushMessage } from "./expo-push.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const msg = (i: number): PushMessage => ({ to: `ExponentPushToken[${i}]`, title: "t", body: "b" });
const noSleep = async () => {};

describe("sendPushMessages", () => {
  it("batches at 100 messages per request and keeps ticket order", async () => {
    const sizes: number[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const batch = JSON.parse(String(init.body)) as PushMessage[];
      sizes.push(batch.length);
      return jsonResponse(200, { data: batch.map((m) => ({ status: "ok", id: m.to })) });
    }) as typeof fetch;

    const tickets = await sendPushMessages(Array.from({ length: 250 }, (_, i) => msg(i)), { fetchImpl });
    expect(sizes).toEqual([100, 100, 50]);
    expect(tickets).toHaveLength(250);
    expect(tickets[249]).toEqual({ status: "ok", id: "ExponentPushToken[249]" });
  });

  it("sends the access token only when given", async () => {
    const seen: (string | undefined)[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).authorization);
      return jsonResponse(200, { data: [{ status: "ok", id: "x" }] });
    }) as typeof fetch;
    await sendPushMessages([msg(1)], { fetchImpl });
    await sendPushMessages([msg(1)], { fetchImpl, accessToken: "secret" });
    expect(seen).toEqual([undefined, "Bearer secret"]);
  });

  it("retries 429 and 5xx, but not 400", async () => {
    let calls = 0;
    const flaky = (async () => {
      calls++;
      return calls < 3 ? jsonResponse(calls === 1 ? 429 : 503, {}) : jsonResponse(200, { data: [{ status: "ok", id: "x" }] });
    }) as typeof fetch;
    await expect(sendPushMessages([msg(1)], { fetchImpl: flaky, sleep: noSleep })).resolves.toHaveLength(1);
    expect(calls).toBe(3);

    let badCalls = 0;
    const bad = (async () => {
      badCalls++;
      return jsonResponse(400, { errors: [{ code: "VALIDATION_ERROR" }] });
    }) as typeof fetch;
    await expect(sendPushMessages([msg(1)], { fetchImpl: bad, sleep: noSleep })).rejects.toThrow(/HTTP 400/);
    expect(badCalls).toBe(1);
  });

  it("rejects a response whose ticket count doesn't match", async () => {
    const fetchImpl = (async () => jsonResponse(200, { data: [] })) as typeof fetch;
    await expect(sendPushMessages([msg(1)], { fetchImpl })).rejects.toThrow(/0 tickets for 1/);
  });
});

describe("getPushReceipts / isDeviceGone", () => {
  it("merges receipts and spots unregistered devices", async () => {
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      const { ids } = JSON.parse(String(init.body)) as { ids: string[] };
      return jsonResponse(200, {
        data: Object.fromEntries(
          ids.map((id) => [
            id,
            id === "gone" ? { status: "error", message: "x", details: { error: "DeviceNotRegistered" } } : { status: "ok" },
          ]),
        ),
      });
    }) as typeof fetch;
    const receipts = await getPushReceipts(["a", "gone"], { fetchImpl });
    expect(isDeviceGone(receipts.a!)).toBe(false);
    expect(isDeviceGone(receipts.gone!)).toBe(true);
  });
});
