// Entry point for the hourly daily-digest job (.github/workflows/digest.yml).
// Safe to run at any time: it only acts on users whose local clock is inside
// their digest window and who haven't had today's digest.
//
// Usage: npm run --workspace services/ingestion digest
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional EXPO_ACCESS_TOKEN
// (only if enhanced push security is on in the Expo dashboard).

import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAdminClient } from "./supabase-client.js";
import { sendDueDigests } from "./digest/send-digests.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "..", "..", "..", "supabase", ".env") });
config({ path: path.resolve(__dirname, "..", ".env") });

const result = await sendDueDigests(createAdminClient(), {
  push: { accessToken: process.env.EXPO_ACCESS_TOKEN || undefined },
  log: (msg) => console.log(msg),
});
console.log(JSON.stringify(result));
