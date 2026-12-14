import { useEffect } from "react";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as Linking from "expo-linking";
import { useColorScheme } from "react-native";

import { AuthProvider, useAuth } from "@/lib/auth-context";
import { ProfileStatusProvider, useProfileStatus } from "@/lib/profile-status-context";

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { session, isLoading: authLoading, completeSessionFromUrl } = useAuth();
  const { hasProfile, isLoading: profileLoading } = useProfileStatus();
  const isLoading = authLoading || (Boolean(session) && profileLoading);

  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync();
  }, [isLoading]);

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
