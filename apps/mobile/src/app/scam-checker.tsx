import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";

type Verdict = "likely_scam" | "caution" | "looks_legitimate";

interface Result {
  verdict: Verdict;
  reasons: string[];
}

const VERDICT_COPY: Record<Verdict, { headline: string; guidance: string }> = {
  likely_scam: {
    headline: "Likely a scam.",
    guidance: "Don't send money, ID, or bank details. Block the contact and don't share your documents.",
  },
  caution: {
    headline: "Some signs of caution.",
    guidance: "Verify the company's domain and contact independently before sharing any personal information.",
  },
  looks_legitimate: {
    headline: "No red flags found.",
    guidance: "Still confirm the company's official site before sharing personal or financial information.",
  },
};

// Design spec C.7: usable without an account, screenshot-friendly (this is
// the growth engine -- gets forwarded into WhatsApp groups), paste-and-check
// with plain-language reasons rather than a bare score.
export default function ScamCheckerScreen() {
  const theme = useTheme();
  const [text, setText] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [reportSent, setReportSent] = useState(false);

  const verdictColor = (v: Verdict) =>
    v === "likely_scam" ? theme.gap : v === "caution" ? theme.caution : theme.verified;

  const check = async () => {
    if (!text.trim()) return;
    setIsChecking(true);
    setErrorText(null);
    setResult(null);
    setReportSent(false);
    const { data, error } = await supabase.functions.invoke<Result>("check-scam", { body: { text: text.trim() } });
    setIsChecking(false);
    if (error || !data) {
      setErrorText("Couldn't check that right now. Try again in a moment.");
      return;
    }
    setResult(data);
  };

  const sendReport = async () => {
    if (!result) return;
    await supabase.from("scam_reports").insert({
      submitted_text: text.trim(),
      shown_verdict: result.verdict,
      shown_reasons: result.reasons,
    });
    setReportSent(true);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <ThemedText type="subtitle">Scam Checker</ThemedText>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <ThemedText type="link" themeColor="textSecondary">
              Close
            </ThemedText>
          </Pressable>
        </View>
        <ThemedText type="default" themeColor="textSecondary">
          Paste a job offer, posting, or recruiter message you're unsure about.
        </ThemedText>

        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Paste the message here..."
          placeholderTextColor={theme.textSecondary}
          multiline
          style={[styles.input, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
        />

        <Pressable
          onPress={check}
          disabled={isChecking || !text.trim()}
          style={[styles.button, { backgroundColor: theme.accent, opacity: isChecking || !text.trim() ? 0.6 : 1 }]}
        >
          {isChecking ? <ActivityIndicator color="#ffffff" /> : <ThemedText type="smallBold" style={styles.buttonText}>Check this</ThemedText>}
        </Pressable>

        {errorText ? (
          <ThemedText type="small" style={{ color: theme.gap }}>
            {errorText}
          </ThemedText>
        ) : null}

        {result ? (
          <View style={[styles.resultCard, { borderColor: theme.rule, backgroundColor: theme.backgroundElement }]}>
            <View style={styles.resultHeader}>
              <View style={[styles.verdictDot, { backgroundColor: verdictColor(result.verdict) }]} />
              <ThemedText type="smallBold" style={{ color: verdictColor(result.verdict) }}>
                {VERDICT_COPY[result.verdict].headline}
              </ThemedText>
            </View>

            {result.reasons.map((r, i) => (
              <View key={i} style={styles.reasonRow}>
                <View style={[styles.reasonDot, { backgroundColor: theme.rule }]} />
                <ThemedText type="default" style={styles.reasonText}>
                  {r}
                </ThemedText>
              </View>
            ))}

            <View style={[styles.divider, { backgroundColor: theme.rule }]} />
            <ThemedText type="small" themeColor="textSecondary">
              {VERDICT_COPY[result.verdict].guidance}
            </ThemedText>

            <Pressable onPress={sendReport} disabled={reportSent} style={styles.reportButton}>
              <ThemedText type="link" themeColor="textSecondary">
                {reportSent ? "Thanks -- this was recorded." : "This looks wrong -- report it"}
              </ThemedText>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.three },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  input: {
    minHeight: 160,
    borderRadius: 4,
    borderWidth: 1,
    padding: Spacing.three,
    fontSize: 16,
    lineHeight: 24,
    textAlignVertical: "top",
  },
  button: { borderRadius: 12, paddingVertical: Spacing.three, alignItems: "center" },
  buttonText: { color: "#ffffff" },
  resultCard: { borderRadius: 4, borderWidth: 1, padding: Spacing.four, gap: Spacing.two },
  resultHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two, marginBottom: Spacing.one },
  verdictDot: { width: 10, height: 10, borderRadius: 5 },
  reasonRow: { flexDirection: "row", gap: Spacing.two, alignItems: "flex-start" },
  reasonDot: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  reasonText: { flex: 1, lineHeight: 24 },
  divider: { height: 1, width: "100%", marginVertical: Spacing.one },
  reportButton: { marginTop: Spacing.two },
});
