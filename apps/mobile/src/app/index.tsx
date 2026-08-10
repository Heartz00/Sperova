import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Linking from "expo-linking";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";

interface JobCard {
  id: string;
  title: string;
  companyName: string | null;
  location: string | null;
  isRemote: boolean;
  country: string | null;
  seniority: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  applyUrl: string;
  trustScore: number | null;
  similarity: number;
}

function trustBadge(score: number | null): { label: string; color: string } {
  if (score === null) return { label: "Unscored", color: "#9aa0a8" };
  if (score >= 70) return { label: "Verified", color: "#2f9e5b" };
  if (score >= 40) return { label: "Caution", color: "#c98a1f" };
  return { label: "Hidden", color: "#c94f4f" };
}

function formatSalary(job: JobCard): string | null {
  if (!job.salaryMin && !job.salaryMax) return null;
  const range = job.salaryMin && job.salaryMax ? `${job.salaryMin.toLocaleString()}-${job.salaryMax.toLocaleString()}` : (job.salaryMin ?? job.salaryMax)!.toLocaleString();
  return `${range} ${job.salaryCurrency ?? ""}`.trim();
}

export default function TodayScreen() {
  const theme = useTheme();
  const { session, signOut } = useAuth();
  const [jobs, setJobs] = useState<JobCard[] | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErrorText(null);
    const { data: matches, error: matchError } = await supabase.rpc("match_jobs_for_user", {
      p_user_id: session!.user.id,
      p_limit: 15,
    });
    if (matchError) {
      setErrorText(matchError.message);
      setJobs([]);
      return;
    }
    if (!matches || matches.length === 0) {
      setJobs([]);
      return;
    }

    const jobIds = matches.map((m: { job_id: string }) => m.job_id);
    const { data: jobRows, error: jobsError } = await supabase
      .from("jobs")
      .select("id, title, location, is_remote, country, seniority, salary_min, salary_max, salary_currency, apply_url, trust_score, companies(name)")
      .in("id", jobIds);
    if (jobsError) {
      setErrorText(jobsError.message);
      setJobs([]);
      return;
    }

    const jobById = new Map(jobRows?.map((j) => [j.id, j]));
    const cards: JobCard[] = [];
    for (const m of matches as { job_id: string; similarity: number }[]) {
      const j = jobById.get(m.job_id);
      if (!j) continue;
      // supabase-js can't infer companies(name) is a to-one relation without
      // generated DB types, so it comes back typed as an array either way.
      const company = Array.isArray(j.companies) ? j.companies[0] : j.companies;
      cards.push({
        id: j.id,
        title: j.title,
        companyName: (company as { name: string | null } | null)?.name ?? null,
        location: j.location,
        isRemote: j.is_remote,
        country: j.country,
        seniority: j.seniority,
        salaryMin: j.salary_min,
        salaryMax: j.salary_max,
        salaryCurrency: j.salary_currency,
        applyUrl: j.apply_url,
        trustScore: j.trust_score,
        similarity: m.similarity,
      });
    }

    setJobs(cards);
  }, [session]);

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
        <ThemedText type="subtitle">Today</ThemedText>
        <Pressable onPress={() => void signOut()}>
          <ThemedText type="link" themeColor="textSecondary">
            Sign out
          </ThemedText>
        </Pressable>
      </View>

      {jobs === null ? (
        <ActivityIndicator style={styles.loading} />
      ) : errorText ? (
        <View style={styles.centered}>
          <ThemedText type="small" style={styles.error}>
            {errorText}
          </ThemedText>
        </View>
      ) : jobs.length === 0 ? (
        <View style={styles.centered}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.centeredText}>
            No matches yet. Check back soon as more jobs come in.
          </ThemedText>
        </View>
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(j) => j.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
          renderItem={({ item }) => {
            const badge = trustBadge(item.trustScore);
            const salary = formatSalary(item);
            return (
              <Pressable
                style={[styles.card, { backgroundColor: theme.backgroundElement }]}
                onPress={() => Linking.openURL(item.applyUrl)}
              >
                <View style={styles.cardHeader}>
                  <ThemedText type="smallBold" style={styles.cardTitle}>
                    {item.title}
                  </ThemedText>
                  <View style={[styles.badge, { backgroundColor: badge.color }]}>
                    <ThemedText type="small" style={styles.badgeText}>
                      {badge.label}
                    </ThemedText>
                  </View>
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.companyName ?? "Unknown company"}
                  {item.isRemote ? " · Remote" : item.location ? ` · ${item.location}` : ""}
                </ThemedText>
                <View style={styles.metaRow}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Match {Math.round(item.similarity * 100)}%
                  </ThemedText>
                  {salary ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {salary}
                    </ThemedText>
                  ) : null}
                  {item.seniority ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {item.seniority}
                    </ThemedText>
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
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
  centeredText: { textAlign: "center" },
  error: { color: "#d64545", textAlign: "center" },
  list: { padding: Spacing.three, gap: Spacing.three },
  card: { borderRadius: 16, padding: Spacing.three, gap: Spacing.one },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: Spacing.two },
  cardTitle: { flex: 1 },
  badge: { borderRadius: 10, paddingHorizontal: Spacing.two, paddingVertical: 2 },
  badgeText: { color: "#ffffff" },
  metaRow: { flexDirection: "row", gap: Spacing.three, marginTop: Spacing.one, flexWrap: "wrap" },
});
