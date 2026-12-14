import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error("EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set");
}

// Anon key only -- this ships inside the app bundle. The service role key
// must never appear here or anywhere under apps/mobile.
//
// The web build pre-renders pages in Node ("output": "static"), where
// AsyncStorage's web backend touches `window` and crashes the render. There
// is no session to load on the server anyway, so skip storage there; the
// browser hydrates with the real session.
const isServer = typeof window === "undefined";

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: isServer ? undefined : AsyncStorage,
    autoRefreshToken: !isServer,
    persistSession: !isServer,
    detectSessionInUrl: false,
    flowType: "implicit",
  },
});
