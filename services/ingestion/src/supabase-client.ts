import { createClient } from "@supabase/supabase-js";

export function createAdminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  }
  // Service role bypasses RLS -- this client is for the pipeline only, never
  // shipped to the mobile app.
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
