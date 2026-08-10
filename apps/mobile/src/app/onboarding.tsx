import { useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as DocumentPicker from "expo-document-picker";

import { ChatBubble } from "@/components/chat-bubble";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
import { useProfileStatus } from "@/lib/profile-status-context";

type FieldKey =
  | "fullName"
  | "headline"
  | "seniority"
  | "skills"
  | "targetRoles"
  | "country"
  | "remotePref"
  | "salaryMin"
  | "currency";

interface Answers {
  fullName?: string;
  headline?: string;
  seniority?: string;
  skills?: string[];
  targetRoles?: string[];
  country?: string;
  remotePref?: string;
  salaryMin?: number;
  currency?: string;
  workAuth?: string;
  experience?: unknown[];
  education?: unknown[];
}

type StepInput =
  | { type: "text" }
  | { type: "multi-text" } // comma-separated -> string[]
  | { type: "number"; optional: true }
  | { type: "choice"; options: { label: string; value: string }[] };

interface Step {
  key: FieldKey;
  prompt: string;
  input: StepInput;
}

const SENIORITY_CHOICES = [
  { label: "Entry-level", value: "entry" },
  { label: "Mid-level", value: "mid" },
  { label: "Senior", value: "senior" },
  { label: "Lead", value: "lead" },
  { label: "Executive", value: "executive" },
];

const REMOTE_CHOICES = [
  { label: "Remote", value: "remote" },
  { label: "Hybrid", value: "hybrid" },
  { label: "On-site", value: "onsite" },
  { label: "Flexible", value: "flexible" },
];

const CURRENCY_CHOICES = [
  { label: "USD", value: "USD" },
  { label: "NGN", value: "NGN" },
  { label: "INR", value: "INR" },
  { label: "GBP", value: "GBP" },
  { label: "EUR", value: "EUR" },
];

const MANUAL_STEPS: Step[] = [
  { key: "fullName", prompt: "Hi! Let's get your profile set up. What's your name?", input: { type: "text" } },
  { key: "headline", prompt: "What's your current or most recent job title?", input: { type: "text" } },
  { key: "seniority", prompt: "How would you describe your experience level?", input: { type: "choice", options: SENIORITY_CHOICES } },
  { key: "skills", prompt: "What are your top skills? (separate with commas)", input: { type: "multi-text" } },
  { key: "targetRoles", prompt: "What roles are you looking for? (separate with commas)", input: { type: "multi-text" } },
  { key: "country", prompt: "Which country are you based in?", input: { type: "text" } },
  { key: "remotePref", prompt: "Remote, hybrid, or on-site work?", input: { type: "choice", options: REMOTE_CHOICES } },
  { key: "salaryMin", prompt: "What's the minimum salary you'd consider? You can skip this.", input: { type: "number", optional: true } },
  { key: "currency", prompt: "What currency is that in?", input: { type: "choice", options: CURRENCY_CHOICES } },
];

const RESUME_CONFIRM_STEPS: Step[] = [
  { key: "targetRoles", prompt: "What roles are you looking for? (separate with commas)", input: { type: "multi-text" } },
  { key: "remotePref", prompt: "Remote, hybrid, or on-site work?", input: { type: "choice", options: REMOTE_CHOICES } },
  { key: "salaryMin", prompt: "What's the minimum salary you'd consider? You can skip this.", input: { type: "number", optional: true } },
  { key: "currency", prompt: "What currency is that in?", input: { type: "choice", options: CURRENCY_CHOICES } },
];

function parseCommaList(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function displayAnswer(step: Step, value: string | number | string[] | undefined): string {
  if (value === undefined || value === "") return "Skipped";
  if (Array.isArray(value)) return value.join(", ");
  if (step.input.type === "choice") {
    const match = step.input.options.find((o) => o.value === value);
    return match?.label ?? String(value);
  }
  return String(value);
}

type Phase = "intro" | "uploading" | "questions" | "saving" | "error";

export default function OnboardingScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const { refetch: refetchProfileStatus } = useProfileStatus();
  const userId = session!.user.id;

  const [phase, setPhase] = useState<Phase>("intro");
  const [transcript, setTranscript] = useState<{ from: "bot" | "user"; text: string }[]>([
    { from: "bot", text: "Hi! I'm here to help build your profile in under 5 minutes." },
    { from: "bot", text: "Do you have a resume you'd like to upload, or would you rather answer a few quick questions?" },
  ]);
  const [activeSteps, setActiveSteps] = useState<Step[]>(MANUAL_STEPS);
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [textValue, setTextValue] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  const currentStep = phase === "questions" ? activeSteps[stepIndex] : undefined;

  function say(from: "bot" | "user", text: string) {
    setTranscript((t) => [...t, { from, text }]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  }

  function beginManualPath() {
    setActiveSteps(MANUAL_STEPS);
    setStepIndex(0);
    setPhase("questions");
    say("bot", MANUAL_STEPS[0]!.prompt);
  }

  async function beginResumePath() {
    const result = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return;

    const file = result.assets[0];
    say("user", `Uploaded: ${file.name}`);
    say("bot", "Reading your resume...");
    setPhase("uploading");

    try {
      const storagePath = `${userId}/${Date.now()}-${file.name}`;
      const fileResponse = await fetch(file.uri);
      const fileBytes = await fileResponse.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from("resumes")
        .upload(storagePath, fileBytes, { contentType: "application/pdf" });
      if (uploadError) throw uploadError;

      const { data: invokeData, error: invokeError } = await supabase.functions.invoke<{
        parsed?: Answers & { workAuth?: string | null; experience?: unknown[]; education?: unknown[] };
        error?: string;
      }>("parse-resume", { body: { storagePath } });
      if (invokeError || !invokeData?.parsed) {
        throw new Error(invokeData?.error ?? invokeError?.message ?? "Parsing failed");
      }
      const parsed = invokeData.parsed;

      await supabase.from("resumes").insert({
        user_id: userId,
        version_name: "Primary",
        storage_path: storagePath,
        mime: "application/pdf",
        parsed_json: parsed,
        is_primary: true,
      });

      setAnswers((a) => ({
        ...a,
        fullName: parsed.fullName ?? undefined,
        headline: parsed.headline ?? undefined,
        seniority: parsed.seniority ?? undefined,
        skills: parsed.skills ?? [],
        country: parsed.country ?? undefined,
        workAuth: parsed.workAuth ?? undefined,
        experience: parsed.experience ?? [],
        education: parsed.education ?? [],
        targetRoles: parsed.targetRoles ?? [],
      }));

      say(
        "bot",
        `Got it -- ${parsed.headline ? `${parsed.headline}, ` : ""}${parsed.skills?.length ? `${parsed.skills.length} skills found. ` : ""}Just a few more questions.`
      );
      setActiveSteps(RESUME_CONFIRM_STEPS);
      setStepIndex(0);
      setTextValue(parsed.targetRoles?.join(", ") ?? "");
      setPhase("questions");
      say("bot", RESUME_CONFIRM_STEPS[0]!.prompt);
    } catch (err) {
      say("bot", "I couldn't read that file — let's do it the quick way instead.");
      beginManualPath();
    }
  }

  function advance(value: string | number | string[] | undefined) {
    const step = currentStep;
    if (!step) return;

    say("user", displayAnswer(step, value));
    const nextAnswers: Answers = { ...answers, [step.key]: value };
    setAnswers(nextAnswers);
    setTextValue("");

    let nextIndex = stepIndex + 1;
    // currency only makes sense if a salary floor was actually given
    if (activeSteps[nextIndex]?.key === "currency" && !nextAnswers.salaryMin) {
      nextIndex += 1;
    }

    if (nextIndex >= activeSteps.length) {
      void save(nextAnswers);
      return;
    }
    setStepIndex(nextIndex);
    say("bot", activeSteps[nextIndex]!.prompt);
  }

  async function save(finalAnswers: Answers) {
    setPhase("saving");
    say("bot", "Setting up your profile...");
    try {
      const bioText = [
        finalAnswers.headline,
        finalAnswers.skills?.join(", "),
        finalAnswers.targetRoles?.length ? `Looking for: ${finalAnswers.targetRoles.join(", ")}` : undefined,
      ]
        .filter(Boolean)
        .join(". ");

      const { error: profileError } = await supabase.from("profiles").insert({
        user_id: userId,
        full_name: finalAnswers.fullName ?? null,
        headline: finalAnswers.headline ?? null,
        country: finalAnswers.country ?? null,
        seniority: finalAnswers.seniority ?? null,
        remote_pref: finalAnswers.remotePref ?? null,
        work_auth: finalAnswers.workAuth ?? null,
        target_roles: finalAnswers.targetRoles ?? [],
        salary_min: finalAnswers.salaryMin ?? null,
        currency: finalAnswers.currency ?? null,
        skills: finalAnswers.skills ?? [],
        experience: finalAnswers.experience ?? [],
        education: finalAnswers.education ?? [],
      });
      if (profileError) throw profileError;

      if (bioText) {
        const { data: embedData } = await supabase.functions.invoke<{ embeddings?: number[][] }>("embed-text", {
          body: { texts: [bioText] },
        });
        const embedding = embedData?.embeddings?.[0];
        if (embedding) {
          await supabase.from("profiles").update({ embedding }).eq("user_id", userId);
        }
      }

      refetchProfileStatus();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Something went wrong saving your profile.");
      setPhase("error");
    }
  }

  function submitTextInput() {
    if (!currentStep) return;
    const trimmed = textValue.trim();
    if (currentStep.input.type === "multi-text") {
      advance(parseCommaList(trimmed));
    } else if (currentStep.input.type === "number") {
      advance(trimmed ? Number(trimmed) : undefined);
    } else {
      if (!trimmed) return;
      advance(trimmed);
    }
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.transcript}>
          {transcript.map((m, i) => (
            <ChatBubble key={i} from={m.from} text={m.text} />
          ))}
          {(phase === "uploading" || phase === "saving") && <ActivityIndicator style={styles.spinner} color={theme.accent} />}
          {phase === "error" && errorText ? (
            <ThemedText type="small" style={{ color: theme.gap, marginTop: Spacing.two }}>
              {errorText}
            </ThemedText>
          ) : null}
        </ScrollView>

        <View style={[styles.inputArea, { borderTopColor: theme.rule }]}>
          {phase === "intro" && (
            <View style={styles.choiceRow}>
              <Pressable style={[styles.choiceButton, { backgroundColor: theme.accent }]} onPress={beginResumePath}>
                <ThemedText type="smallBold" style={styles.choiceButtonText}>
                  Upload resume (PDF)
                </ThemedText>
              </Pressable>
              <Pressable style={[styles.choiceButton, styles.choiceButtonSecondary, { borderColor: theme.rule }]} onPress={beginManualPath}>
                <ThemedText type="smallBold">Answer questions</ThemedText>
              </Pressable>
            </View>
          )}

          {phase === "questions" && currentStep?.input.type === "choice" && (
            <View style={styles.choiceRow}>
              {currentStep.input.options.map((opt) => (
                <Pressable key={opt.value} style={[styles.choiceButton, { backgroundColor: theme.accent }]} onPress={() => advance(opt.value)}>
                  <ThemedText type="smallBold" style={styles.choiceButtonText}>
                    {opt.label}
                  </ThemedText>
                </Pressable>
              ))}
              {currentStep.key === "salaryMin" ? null : null}
            </View>
          )}

          {phase === "questions" && (currentStep?.input.type === "text" || currentStep?.input.type === "multi-text" || currentStep?.input.type === "number") && (
            <View style={styles.textRow}>
              <TextInput
                value={textValue}
                onChangeText={setTextValue}
                placeholder="Type your answer..."
                placeholderTextColor={theme.textSecondary}
                keyboardType={currentStep.input.type === "number" ? "numeric" : "default"}
                style={[styles.textInput, { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
                onSubmitEditing={submitTextInput}
              />
              <Pressable style={[styles.sendButton, { backgroundColor: theme.accent }]} onPress={submitTextInput}>
                <ThemedText type="smallBold" style={styles.choiceButtonText}>
                  {"optional" in currentStep.input && currentStep.input.optional && !textValue ? "Skip" : "Send"}
                </ThemedText>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  transcript: { padding: Spacing.three, paddingBottom: Spacing.four },
  spinner: { marginTop: Spacing.two },
  inputArea: { borderTopWidth: 1, padding: Spacing.three },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  choiceButton: {
    borderRadius: 20,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  choiceButtonSecondary: { backgroundColor: "transparent", borderWidth: 1 },
  choiceButtonText: { color: "#ffffff" },
  textRow: { flexDirection: "row", gap: Spacing.two, alignItems: "center" },
  textInput: { flex: 1, borderRadius: 4, borderWidth: 1, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, fontSize: 16 },
  sendButton: { borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
});
