// Push notifications for the daily digest (expo-notifications, SDK 57).
//
// Remote push needs a development or store build linked to an EAS project
// (Constants.easConfig / expo.extra.eas.projectId) -- it doesn't work in
// Expo Go on Android, and there are no push tokens on web. Every function
// here degrades to a state the Digest screen can explain instead of throwing.

import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { supabase } from "./supabase";

/** Must match DIGEST_CHANNEL_ID in services/ingestion/src/digest/send-digests.ts. */
export const DIGEST_CHANNEL_ID = "daily-digest";

export type PushState =
  | "unsupported" // web
  | "not-configured" // no EAS project id in this build
  | "undetermined" // never asked
  | "denied"
  | "enabled"
  | "error";

export const pushSupported = Platform.OS === "ios" || Platform.OS === "android";

function easProjectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

let configured = false;

/** Show digest notifications even when the app is open. Call once at startup. */
export function configureNotifications() {
  if (!pushSupported || configured) return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  // On Android 13+ the channel has to exist before the token request for the
  // permission prompt to appear.
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(DIGEST_CHANNEL_ID, {
    name: "Daily digest",
    description: "Your morning summary of new jobs open to you",
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Current state without prompting. */
export async function getPushState(): Promise<PushState> {
  if (!pushSupported) return "unsupported";
  if (!easProjectId()) return "not-configured";
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return "enabled";
  return status === "denied" ? "denied" : "undetermined";
}

async function currentToken(): Promise<string | null> {
  const projectId = easProjectId();
  if (!projectId) return null;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/**
 * Registers this device for digest pushes. With prompt=false it only
 * refreshes the token when permission was already granted (tokens can
 * change), so it is safe to call on every app start.
 */
export async function enablePush({ prompt }: { prompt: boolean }): Promise<PushState> {
  if (!pushSupported) return "unsupported";
  if (!easProjectId()) return "not-configured";
  try {
    await ensureChannel();
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted" && prompt) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== "granted") return status === "denied" ? "denied" : "undetermined";

    const token = await currentToken();
    if (!token) return "not-configured";
    const { error } = await supabase.rpc("register_push_token", { p_token: token, p_platform: Platform.OS });
    return error ? "error" : "enabled";
  } catch {
    // getExpoPushTokenAsync needs the network and can fail transiently.
    return "error";
  }
}

/** Stops digest pushes to this device (call while still signed in). */
export async function disablePushForDevice(): Promise<void> {
  if (!pushSupported) return;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return;
    const token = await currentToken();
    if (token) await supabase.rpc("unregister_push_token", { p_token: token });
  } catch {
    // Best effort: the digest job also drops tokens Expo reports as gone.
  }
}
