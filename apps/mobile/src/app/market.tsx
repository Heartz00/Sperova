import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { CATEGORY_LABELS, type JobCategory } from "@/lib/eligibility";
import { salaryText } from "@/lib/job-facts";

// The "end of report" summary from the remote job search brief, computed
// server-side by market_snapshot(): how many remote roles in the three
// target families are open to the user, who's hiring, what pays, and which
// skills employers ask for. Scoped to the user's country by their profile.

const WINDOW_DAYS = 14;

interface Snapshot {
  country_code: string | null;
  days: number;
  confirmed_total: number;
  unconfirmed_total: number;
  new_last_24h: number;
  closing_within_7d: number;
  by_category: Partial<Record<JobCategory, number>>;
  top_companies: { name: string; jobs: number }[];
  top_paid: { id: string; title: string; company: string | null; salary_min: number | null; salary_max: number | null; currency: string }[];
  top_skills: { name: string; jobs: number }[];
}

const CATEGORY_ORDER: JobCategory[] = ["ai_ml", "data", "software"];

export default function MarketScreen() {
  const theme = useTheme();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    setErrorText(null);
    const { data, error } = await supabase.rpc("market_snapshot", { p_days: WINDOW_DAYS });
    if (error) {
      setErrorText(error.message);
      return;
    }
    setSnapshot(data as Snapshot);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <ThemedText type="subtitle">Market</ThemedText>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <ThemedText type="link" themeColor="textSecondary">
            Back
          </ThemedText>
        </Pressable>
      </View>

      {errorText ? (
        <View style={styles.centered}>
          <ThemedText type="small" style={{ color: theme.gap, textAlign: "center" }}>
            {errorText}
          </ThemedText>
        </View>
      ) : !snapshot ? (
        <ActivityIndicator style={styles.loading} color={theme.accent} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
        >
          <ThemedText type="small" themeColor="textSecondary">
            Remote AI/ML, Data and Software roles posted in the last {snapshot.days} days
            {snapshot.country_code ? " that can hire where you live" : ""}.
            {!snapshot.country_code ? " Add your country to your profile to see what's open to you." : ""}
          </ThemedText>

          <View style={styles.tiles}>
            <StatTile value={snapshot.confirmed_total} label="Verified open to you" theme={theme} />
            <StatTile value={snapshot.new_last_24h} label="New in the last day" theme={theme} />
            <StatTile value={snapshot.closing_within_7d} label="Closing within a week" theme={theme} />
          </View>
          {snapshot.unconfirmed_total > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Plus {snapshot.unconfirmed_total} more whose postings don't say where they hire -- check before applying.
            </ThemedText>
          ) : null}

          <Section title="By category" theme={theme}>
            <BarList
              rows={CATEGORY_ORDER.map((c) => ({ label: CATEGORY_LABELS[c], value: snapshot.by_category[c] ?? 0 }))}
              theme={theme}
              empty="No verified openings in these categories yet."
            />
          </Section>

          <Section title="Who's hiring you" theme={theme}>
            <BarList
              rows={snapshot.top_companies.map((c) => ({ label: c.name, value: c.jobs }))}
              theme={theme}
              empty="No companies with verified openings yet."
            />
          </Section>

          <Section title="Skills employers ask for" theme={theme}>
            <BarList
              rows={snapshot.top_skills.map((s) => ({ label: s.name, value: s.jobs }))}
              theme={theme}
              unit="job"
              empty="Not enough openings to rank skills yet."
            />
          </Section>

          <Section title="Best disclosed pay" theme={theme}>
            {snapshot.top_paid.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                None of the verified openings disclose a USD, GBP or EUR salary yet.
              </ThemedText>
            ) : (
              snapshot.top_paid.map((j) => (
                <Pressable
                  key={j.id}
                  onPress={() => router.push({ pathname: "/job/[id]", params: { id: j.id } })}
                  style={[styles.paidRow, { borderColor: theme.rule }]}
                >
                  <View style={styles.paidText}>
                    <ThemedText type="smallBold">{j.title}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {j.company ?? "Unknown company"}
                    </ThemedText>
                  </View>
                  <ThemedText type="small">{salaryText(j.salary_min, j.salary_max, j.currency)}</ThemedText>
                </Pressable>
              ))
            )}
            <ThemedText type="small" themeColor="textSecondary">
              Figures are as posted, in their own currency -- not converted.
            </ThemedText>
          </Section>

          <Section title="How to use this" theme={theme}>
            <ThemedText type="small" themeColor="textSecondary">
              Apply to verified roles first, starting with anything closing this week. Tailor your resume to the top skills
              above, and set a follow-up date in the Tracker for each application -- a week is typical.
            </ThemedText>
          </Section>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function StatTile({ value, label, theme }: { value: number; label: string; theme: ReturnType<typeof useTheme> }) {
  return (
    <View style={[styles.tile, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}>
      <ThemedText type="subtitle">{value.toLocaleString()}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

function Section({ title, theme, children }: { title: string; theme: ReturnType<typeof useTheme>; children: React.ReactNode }) {
  return (
    <View style={[styles.section, { borderColor: theme.rule }]}>
      <ThemedText type="code" themeColor="textSecondary" style={styles.sectionTitle}>
        {title.toUpperCase()}
      </ThemedText>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

// Ranked horizontal bars: one series, one hue (the accent), value printed as
// text beside every bar so nothing depends on reading the bar length alone.
function BarList({
  rows,
  theme,
  unit,
  empty,
}: {
  rows: { label: string; value: number }[];
  theme: ReturnType<typeof useTheme>;
  unit?: string;
  empty: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (max === 0) {
    return (
      <ThemedText type="small" themeColor="textSecondary">
        {empty}
      </ThemedText>
    );
  }
  return (
    <View style={styles.bars} accessibilityRole="list">
      {rows.map((r) => (
        <View key={r.label} style={styles.barRow} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
          <View style={styles.barLabels}>
            <ThemedText type="small" style={styles.barLabel} numberOfLines={1}>
              {r.label}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {r.value.toLocaleString()}
              {unit ? ` ${unit}${r.value === 1 ? "" : "s"}` : ""}
            </ThemedText>
          </View>
          <View style={styles.barTrack}>
            {r.value > 0 ? <View style={[styles.bar, { width: `${(r.value / max) * 100}%`, backgroundColor: theme.accent }]} /> : null}
          </View>
        </View>
      ))}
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
  loading: { marginTop: Spacing.six },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.four },
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tile: { flexGrow: 1, flexBasis: 100, borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: Spacing.half },
  section: { borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: Spacing.two },
  sectionTitle: { letterSpacing: 0.5, fontSize: 11 },
  sectionBody: { gap: Spacing.two },
  bars: { gap: Spacing.two },
  barRow: { gap: Spacing.one },
  barLabels: { flexDirection: "row", justifyContent: "space-between", gap: Spacing.two },
  barLabel: { flexShrink: 1 },
  barTrack: { height: 8 },
  bar: { height: 8, borderTopRightRadius: 4, borderBottomRightRadius: 4, minWidth: 4 },
  paidRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: Spacing.two, borderTopWidth: 1, paddingTop: Spacing.two },
  paidText: { flexShrink: 1 },
});
