import { useEffect } from "react";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import { useColorScheme } from "react-native";

import { AuthProvider, useAuth } from "@/lib/auth-context";
import { ProfileStatusProvider, useProfileStatus } from "@/lib/profile-status-context";
import { configureNotifications, enablePush, pushSupported } from "@/lib/push";

SplashScreen.preventAutoHideAsync();
configureNotifications();

/**
 * Opens the screen a tapped notification points at (data.url, e.g. the
 * digest's "/digest"), including the tap that cold-started the app. Waits
 * until auth has resolved so the protected route exists to navigate to.
 */
function useNotificationTaps(ready: boolean) {
  useEffect(() => {
    if (!pushSupported || !ready) return;
    function open(notification: Notifications.Notification) {
      const url = notification.request.content.data?.url;
      if (url === "/digest") router.push("/digest");
    }
    const last = Notifications.getLastNotificationResponse();
    if (last?.notification) {
      open(last.notification);
      void Notifications.clearLastNotificationResponseAsync();
    }
    const subscription = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification));
    return () => subscription.remove();
  }, [ready]);
}

function RootNavigator() {
  const { session, isLoading: authLoading, completeSessionFromUrl } = useAuth();
  const { hasProfile, isLoading: profileLoading } = useProfileStatus();
  const isLoading = authLoading || (Boolean(session) && profileLoading);

  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

  const signedIn = Boolean(session) && hasProfile && !isLoading;
  useNotificationTaps(signedIn);

  // Expo push tokens can change; re-register silently on each launch if the
  // user already allowed notifications. Never prompts here.
  useEffect(() => {
    if (signedIn) void enablePush({ prompt: false });
  }, [signedIn]);

  useEffect(() => {
    const handleUrl = ({ url }: { url: string }) => {
      if (url.includes("confirm-email")) void completeSessionFromUrl(url);
    };
    Linking.getInitialURL().then((url) => {
      if (url) handleUrl({ url });
    });
    const subscription = Linking.addEventListener("url", handleUrl);
    return () => subscription.remove();
  }, [completeSessionFromUrl]);

  if (isLoading) return null;

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && !hasProfile}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={Boolean(session) && hasProfile}>
        <Stack.Screen name="index" />
        <Stack.Screen name="job/[id]" />
        <Stack.Screen name="tracker" />
        <Stack.Screen name="market" />
        <Stack.Screen name="digest" />
      </Stack.Protected>
      {/* Always reachable regardless of auth state -- the Scam Checker
          (design spec C.7) is explicitly usable without an account. */}
      <Stack.Screen name="scam-checker" options={{ presentation: "modal" }} />
    </Stack>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <ProfileStatusProvider>
          <RootNavigator />
        </ProfileStatusProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
