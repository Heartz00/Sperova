import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
import { CATEGORY_LABELS, type JobCategory } from "@/lib/eligibility";
import { closesLabel } from "@/lib/job-facts";
import { enablePush, getPushState, pushSupported, type PushState } from "@/lib/push";

// Shape returned by the build_digest() SQL function
// (supabase/migrations/20261214120000_daily_digest.sql).
interface DigestJob {
  job_id: string;
  title: string;
  company: string | null;
  category: JobCategory | null;
  verified: boolean;
  similarity: number;
  expires_at: string | null;
}
interface DigestReminder {
  application_id: string;
  job_id: string;
  title: string;
  company: string | null;
  follow_up_on?: string;
  deadline?: string;
}
interface DigestSummary {
  new_total: number;
  verified_new: number;
  by_category: Record<JobCategory, number>;
  top: DigestJob[];
  since: string;
  follow_ups_due: DigestReminder[];
  closing_soon: DigestReminder[];
}

interface Settings {
  enabled: boolean;
  hour: number;
  timezone: string;
}

const HOURS = [6, 7, 8, 9, 10];

function deviceTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

/** YYYY-MM-DD in the given IANA zone. */
function localDate(timezone: string, at = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

function hourLabel(h: number): string {
  if (h === 0) return "12am";
  if (h === 12) return "12pm";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function friendlyDay(date: string, today: string): string {
  if (date === today) return "today";
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function DigestScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session!.user.id;

  const [settings, setSettings] = useState<Settings | null>(null);
  const [digest, setDigest] = useState<{ summary: DigestSummary; date: string; stored: boolean } | null>(null);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErrorText(null);
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("digest_enabled, digest_hour, timezone")
      .eq("id", userId)
      .single();
    if (userError) {
      setErrorText(userError.message);
      return;
    }
    const s: Settings = { enabled: user.digest_enabled, hour: user.digest_hour, timezone: user.timezone };
    setSettings(s);

    const today = localDate(s.timezone);
    const { data: latest } = await supabase
      .from("daily_digests")
      .select("digest_date, summary")
      .eq("user_id", userId)
      .order("digest_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latest && latest.digest_date === today) {
      setDigest({ summary: latest.summary as DigestSummary, date: latest.digest_date, stored: true });
    } else {
      // Before this morning's digest exists, preview what it would say.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: preview, error: previewError } = await supabase.rpc("build_digest", {
        p_user_id: userId,
        p_since: since,
        p_today: today,
        p_limit: 5,
      });
      if (previewError) setErrorText(previewError.message);
      else setDigest({ summary: preview as DigestSummary, date: today, stored: false });
    }

    setPushState(await getPushState());
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async (next: Settings) => {
    setSettings(next);
    const { error } = await supabase
      .from("users")
      .update({ digest_enabled: next.enabled, digest_hour: next.hour, timezone: next.timezone })
      .eq("id", userId);
    if (error) setErrorText(error.message);
  };

  const turnOnPush = async () => {
    setBusy(true);
    setPushState(await enablePush({ prompt: true }));
    setBusy(false);
  };

  if (!settings || !digest) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <Header theme={theme} />
        {errorText ? (
          <ThemedText type="small" style={[styles.pad, { color: theme.gap }]}>
            {errorText}
          </ThemedText>
        ) : (
          <ActivityIndicator style={styles.loading} color={theme.accent} />
        )}
      </SafeAreaView>
    );
  }

  const s = digest.summary;
  const today = localDate(settings.timezone);
  const deviceTz = deviceTimezone();
  const partial = s.new_total - s.verified_new;
  const categories = (Object.keys(CATEGORY_LABELS) as JobCategory[])
    .filter((c) => (s.by_category?.[c] ?? 0) > 0)
    .map((c) => `${CATEGORY_LABELS[c]} ${s.by_category[c]}`);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Header theme={theme} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.block}>
          <ThemedText type="code" themeColor="textSecondary" style={styles.kicker}>
            {digest.stored
              ? `${hourLabel(settings.hour).toUpperCase()} DIGEST · ${friendlyDay(digest.date, today).toUpperCase()}`
              : `PREVIEW · NEXT DIGEST AT ${hourLabel(settings.hour).toUpperCase()}`}
          </ThemedText>
          <ThemedText type="subtitle">
            {s.verified_new > 0
              ? `${s.verified_new} new ${s.verified_new === 1 ? "job" : "jobs"} verified open to you`
              : s.new_total > 0
                ? `${s.new_total} new ${s.new_total === 1 ? "match" : "matches"} to check`
                : "No new matches since yesterday"}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {s.new_total > 0
              ? [partial > 0 ? `${partial} partially verified` : null, categories.join(" · ") || null].filter(Boolean).join(" -- ")
              : "Sperova only counts roles that can hire where you live, so quiet days happen. Your Today list still has everything open."}
          </ThemedText>
        </View>

        {s.top.length > 0 ? (
          <View style={styles.block}>
            <ThemedText type="code" themeColor="textSecondary" style={styles.kicker}>
              TOP NEW MATCHES
            </ThemedText>
            {s.top.map((j) => {
              const closes = closesLabel(j.expires_at);
              return (
                <Pressable
                  key={j.job_id}
                  style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
                  onPress={() => router.push({ pathname: "/job/[id]", params: { id: j.job_id, similarity: String(j.similarity) } })}
                >
                  <ThemedText type="smallBold">{j.title}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {j.company ?? "Unknown company"}
                    {j.category ? ` · ${CATEGORY_LABELS[j.category]}` : ""}
                  </ThemedText>
                  <View style={styles.row}>
                    <View style={[styles.dot, { backgroundColor: j.verified ? theme.verified : theme.caution }]} />
                    <ThemedText type="small" themeColor="textSecondary">
                      {j.verified ? "Verified for you" : "Partially verified"}
                    </ThemedText>
                    {closes ? (
                      <ThemedText type="small" style={{ color: theme.caution }}>
                        · {closes}
                      </ThemedText>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {s.new_total > s.top.length ? (
              <Pressable onPress={() => router.push("/")}>
                <ThemedText type="link" style={{ color: theme.accent }}>
                  See all {s.new_total} on Today
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {s.follow_ups_due.length > 0 || s.closing_soon.length > 0 ? (
          <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.caution }]}>
            <ThemedText type="smallBold">Needs attention</ThemedText>
            {s.follow_ups_due.map((r) => (
              <ThemedText key={`f-${r.application_id}`} type="small">
                Follow up with {r.company ?? "the employer"} about {r.title}.
              </ThemedText>
            ))}
            {s.closing_soon.map((r) => (
              <ThemedText key={`d-${r.application_id}`} type="small">
                {r.title}
                {r.company ? ` at ${r.company}` : ""} closes {r.deadline === today ? "today" : r.deadline} -- saved, not applied.
              </ThemedText>
            ))}
            <Pressable onPress={() => router.push("/tracker")}>
              <ThemedText type="link" style={{ color: theme.accent }}>
                Open Tracker
              </ThemedText>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.rule, { backgroundColor: theme.rule }]} />

        <View style={styles.block}>
          <ThemedText type="code" themeColor="textSecondary" style={styles.kicker}>
            DIGEST SETTINGS
          </ThemedText>
          <View style={styles.settingRow}>
            <View style={styles.settingText}>
              <ThemedText type="smallBold">Daily digest</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                New jobs open to you since the last digest, plus follow-ups and deadlines from your Tracker.
              </ThemedText>
            </View>
            <Switch
              value={settings.enabled}
              onValueChange={(enabled) => void saveSettings({ ...settings, enabled })}
              trackColor={{ true: theme.accent, false: theme.rule }}
            />
          </View>

          {settings.enabled ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Arrives at
              </ThemedText>
              <View style={styles.chips}>
                {HOURS.map((h) => {
                  const selected = settings.hour === h;
                  return (
                    <Pressable
                      key={h}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => void saveSettings({ ...settings, hour: h })}
                      style={[
                        styles.chip,
                        { borderColor: selected ? theme.accent : theme.rule, backgroundColor: selected ? theme.backgroundSelected : "transparent" },
                      ]}
                    >
                      <ThemedText type="small" style={{ color: selected ? theme.accent : theme.textSecondary }}>
                        {hourLabel(h)}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                Time zone: {settings.timezone.replace(/_/g, " ")}
              </ThemedText>
              {deviceTz && deviceTz !== settings.timezone ? (
                <Pressable onPress={() => void saveSettings({ ...settings, timezone: deviceTz })}>
                  <ThemedText type="link" style={{ color: theme.accent }}>
                    Use this device's time zone ({deviceTz.replace(/_/g, " ")})
                  </ThemedText>
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>

        {settings.enabled ? <PushStatus state={pushState} busy={busy} onEnable={turnOnPush} theme={theme} /> : null}

        {errorText ? (
          <ThemedText type="small" style={{ color: theme.gap }}>
            {errorText}
          </ThemedText>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ theme }: { theme: ReturnType<typeof useTheme> }) {
  return (
    <View style={styles.header}>
      <ThemedText type="subtitle">Digest</ThemedText>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
        <ThemedText type="link" style={{ color: theme.textSecondary }}>
          Done
        </ThemedText>
      </Pressable>
    </View>
  );
}

function PushStatus({
  state,
  busy,
  onEnable,
  theme,
}: {
  state: PushState | null;
  busy: boolean;
  onEnable: () => void;
  theme: ReturnType<typeof useTheme>;
}) {
  if (state === null) return null;

  let message: string;
  let action: { label: string; onPress: () => void } | null = null;
  switch (state) {
    case "unsupported":
      message = pushSupported
        ? "Notifications aren't available on this device."
        : "Push notifications come with the Sperova mobile app. On the web, your digest is here every morning.";
      break;
    case "not-configured":
      message = "This build of the app isn't set up for notifications yet, so your digest appears here instead.";
      break;
    case "enabled":
      message = "Notifications are on for this device.";
      break;
    case "denied":
      message = "Notifications are blocked for Sperova. Turn them on in your phone's settings to get the digest.";
      action = { label: "Open settings", onPress: () => void Linking.openSettings() };
      break;
    case "error":
      message = "Couldn't set up notifications just now. Check your connection and try again.";
      action = { label: "Try again", onPress: onEnable };
      break;
    default:
      message = "Get the digest as a notification each morning.";
      action = { label: "Turn on notifications", onPress: onEnable };
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}>
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: state === "enabled" ? theme.verified : theme.caution }]} />
        <ThemedText type="small" style={styles.settingText}>
          {message}
        </ThemedText>
      </View>
      {action ? (
        <Pressable onPress={action.onPress} disabled={busy} accessibilityRole="button">
          {busy ? (
            <ActivityIndicator color={theme.accent} />
          ) : (
            <ThemedText type="link" style={{ color: theme.accent }}>
              {action.label}
            </ThemedText>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  pad: { padding: Spacing.three },
  loading: { marginTop: Spacing.six },
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six, ...(Platform.OS === "web" ? { maxWidth: 720, width: "100%", alignSelf: "center" } : null) },
  block: { gap: Spacing.two },
  kicker: { letterSpacing: 0.5, fontSize: 11 },
  card: { borderRadius: 4, borderWidth: 1, padding: Spacing.three, gap: Spacing.two },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.two, flexWrap: "wrap" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rule: { height: 1, width: "100%" },
  settingRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  settingText: { flex: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
});
