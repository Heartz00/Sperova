import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useAuth } from "@/lib/auth-context";
import { Spacing } from "@/constants/theme";

export default function SignInScreen() {
  const theme = useTheme();
  const { signInWithPassword, signUpWithPassword } = useAuth();

  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-up");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);

  const submit = async () => {
    setError(null);
    if (!email.trim() || password.length < 6) {
      setError("Enter a valid email and a password with at least 6 characters.");
      return;
    }
    setIsSubmitting(true);
    if (mode === "sign-up") {
      const { error: authError, needsEmailConfirmation } = await signUpWithPassword(email.trim(), password);
      setIsSubmitting(false);
      if (authError) setError(authError);
      else if (needsEmailConfirmation) setAwaitingConfirmation(true);
    } else {
      const { error: authError } = await signInWithPassword(email.trim(), password);
      setIsSubmitting(false);
      if (authError) setError(authError);
    }
  };

  if (awaitingConfirmation) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <View style={styles.content}>
          <ThemedText type="title">Check your email</ThemedText>
          <ThemedText type="default" themeColor="textSecondary" style={styles.tagline}>
            We sent a confirmation link to {email.trim()}. Tap it on this device to finish creating your account.
          </ThemedText>
          <Pressable onPress={() => setAwaitingConfirmation(false)} style={styles.switchMode}>
            <ThemedText type="link" themeColor="textSecondary">
              Back
            </ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.content}>
        <ThemedText type="title">Sperova</ThemedText>
        <ThemedText type="subtitle" themeColor="textSecondary" style={styles.tagline}>
          Hope, made practical.
        </ThemedText>

        <View style={styles.form}>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            placeholderTextColor={theme.textSecondary}
            secureTextEntry
            autoCapitalize="none"
            style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
          />

          {error ? (
            <ThemedText type="small" style={{ color: theme.gap }}>
              {error}
            </ThemedText>
          ) : null}

          <Pressable
            onPress={submit}
            disabled={isSubmitting}
            style={[styles.button, { backgroundColor: theme.accent, opacity: isSubmitting ? 0.6 : 1 }]}
          >
            {isSubmitting ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <ThemedText type="smallBold" style={styles.buttonText}>
                {mode === "sign-up" ? "Create account" : "Sign in"}
              </ThemedText>
            )}
          </Pressable>

          <Pressable onPress={() => setMode(mode === "sign-up" ? "sign-in" : "sign-up")} style={styles.switchMode}>
            <ThemedText type="link" themeColor="textSecondary">
              {mode === "sign-up" ? "Already have an account? Sign in" : "New here? Create an account"}
            </ThemedText>
          </Pressable>
        </View>

        <View style={[styles.footerRule, { backgroundColor: theme.rule }]} />
        <Pressable onPress={() => router.push("/scam-checker")} style={styles.scamCheckerLink}>
          <ThemedText type="link" themeColor="textSecondary">
            Got a suspicious job offer? Check it -- no account needed.
          </ThemedText>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1, justifyContent: "center", paddingHorizontal: Spacing.four },
  tagline: { marginTop: Spacing.one, marginBottom: Spacing.five },
  form: { gap: Spacing.three },
  input: {
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    fontSize: 16,
  },
  button: {
    borderRadius: 12,
    paddingVertical: Spacing.three,
    alignItems: "center",
    marginTop: Spacing.two,
  },
  buttonText: { color: "#ffffff" },
  switchMode: { alignItems: "center", marginTop: Spacing.two },
  footerRule: { height: 1, width: "100%", marginTop: Spacing.six },
  scamCheckerLink: { alignItems: "center", marginTop: Spacing.four },
});
