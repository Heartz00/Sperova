import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Linking from "expo-linking";

import { ThemedText } from "@/components/themed-text";
import { Triad } from "@/components/triad";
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
  trustReasons: string[];
  similarity: number;
}

interface ProfileSignals {
  seniority: string | null;
  country: string | null;
  remotePref: string | null;
  salaryMin: number | null;
  currency: string | null;
  targetRoles: string[];
}

function formatSalary(job: JobCard): string | null {
  if (!job.salaryMin && !job.salaryMax) return null;
  const range = job.salaryMin && job.salaryMax ? `${job.salaryMin.toLocaleString()}-${job.salaryMax.toLocaleString()}` : (job.salaryMin ?? job.salaryMax)!.toLocaleString();
  return `${range} ${job.salaryCurrency ?? ""}`.trim();
}

// Readiness is a structural-fit proxy -- seniority band, location/remote fit,
// and salary floor -- computed from data we already have. It is deliberately
// distinct from Match (semantic similarity) and Trust (posting integrity).
// A full skills-gap Readiness score (Your Fit / Your Gaps) is spec'd for the
// job detail screen and is follow-up work, not implemented here yet.
function computeReadiness(job: JobCard, profile: ProfileSignals | null): { pct: number; reasons: string[] } {
  const reasons: string[] = [];
  let points = 0;
  let maxPoints = 0;

  maxPoints += 40;
  if (!profile?.seniority || !job.seniority) {
    points += 20;
    reasons.push("Seniority level not fully specified on one side, so this is a partial signal.");
  } else if (profile.seniority === job.seniority) {
    points += 40;
    reasons.push(`Seniority matches -- you're ${profile.seniority}, they want ${job.seniority}.`);
  } else {
    reasons.push(`Seniority gap -- you're ${profile.seniority}, they want ${job.seniority}.`);
  }

  maxPoints += 30;
  if (job.isRemote) {
    points += 30;
    reasons.push("This role is remote.");
  } else if (!profile?.country || !job.country) {
    points += 15;
  } else if (job.country.toLowerCase().includes(profile.country.toLowerCase()) || profile.country.toLowerCase().includes(job.country.toLowerCase())) {
    points += 30;
    reasons.push(`Location fits -- ${job.location ?? job.country}.`);
  } else {
    reasons.push(`Location may not fit -- role is in ${job.country}.`);
  }

  maxPoints += 30;
  if (!profile?.salaryMin || !job.salaryMax || !job.salaryCurrency || !profile.currency || job.salaryCurrency !== profile.currency) {
    points += 15;
    reasons.push("Salary not disclosed or not comparable, so this can't be confirmed.");
  } else if (job.salaryMax >= profile.salaryMin) {
    points += 30;
    reasons.push("Salary range meets your minimum.");
  } else {
    reasons.push("Salary range is below your stated minimum.");
  }

  return { pct: Math.round((points / maxPoints) * 100), reasons };
}

export default function TodayScreen() {
  const theme = useTheme();
  const { session, signOut } = useAuth();
  const [jobs, setJobs] = useState<JobCard[] | null>(null);
  const [profile, setProfile] = useState<ProfileSignals | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErrorText(null);

    const { data: profileRow } = await supabase
      .from("profiles")
      .select("seniority, country, remote_pref, salary_min, currency, target_roles")
      .eq("user_id", session!.user.id)
      .maybeSingle();
    setProfile(
      profileRow
        ? {
            seniority: profileRow.seniority,
            country: profileRow.country,
            remotePref: profileRow.remote_pref,
            salaryMin: profileRow.salary_min,
            currency: profileRow.currency,
            targetRoles: profileRow.target_roles ?? [],
          }
        : null,
    );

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
      .select(
        "id, title, location, is_remote, country, seniority, salary_min, salary_max, salary_currency, apply_url, trust_score, trust_reasons, companies(name)",
      )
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
        trustReasons: Array.isArray(j.trust_reasons) ? (j.trust_reasons as string[]) : [],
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

  const strongFits = jobs?.filter((j) => j.similarity >= 0.75).length ?? 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View>
          <ThemedText type="subtitle">Today</ThemedText>
          {jobs && jobs.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {jobs.length} job{jobs.length === 1 ? "" : "s"} today.{" "}
              {strongFits > 0 ? `${strongFits} ${strongFits === 1 ? "is a strong fit" : "are strong fits"}.` : ""}
            </ThemedText>
          ) : null}
        </View>
        <Pressable onPress={() => void signOut()}>
          <ThemedText type="link" themeColor="textSecondary">
            Sign out
          </ThemedText>
        </Pressable>
      </View>

      {jobs === null ? (
        <ActivityIndicator style={styles.loading} color={theme.accent} />
      ) : errorText ? (
        <View style={styles.centered}>
          <ThemedText type="small" style={{ color: theme.gap, textAlign: "center" }}>
            {errorText}
          </ThemedText>
        </View>
      ) : jobs.length === 0 ? (
        <View style={styles.centered}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.centeredText}>
            No new matches today.
            {profile && profile.targetRoles.length > 0
              ? ` Your profile is looking for ${profile.targetRoles.join(", ")} -- adding a skill or widening to remote would surface more.`
              : " Adding more skills to your profile would surface more."}
          </ThemedText>
        </View>
      ) : (
        <FlatList
          data={jobs}
          keyExtractor={(j) => j.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
          ListFooterComponent={
            <View style={styles.footer}>
              <View style={[styles.footerRule, { backgroundColor: theme.rule }]} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.centeredText}>
                That's today's brief. Tomorrow's arrives at 8am.
              </ThemedText>
            </View>
          }
          renderItem={({ item }) => {
            const salary = formatSalary(item);
            const readiness = computeReadiness(item, profile);
            return (
              <Pressable
                style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
                onPress={() => Linking.openURL(item.applyUrl)}
              >
                <ThemedText type="smallBold" style={styles.cardTitle}>
                  {item.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.companyName ?? "Unknown company"}
                  {item.isRemote ? " · Remote" : item.location ? ` · ${item.location}` : ""}
                  {salary ? ` · ${salary}` : ""}
                </ThemedText>

                <View style={styles.triadWrap}>
                  <Triad
                    matchPct={Math.round(item.similarity * 100)}
                    trustScore={item.trustScore}
                    trustReasons={item.trustReasons}
                    readinessPct={readiness.pct}
                    readinessReasons={readiness.reasons}
                  />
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
    alignItems: "flex-start",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  loading: { marginTop: Spacing.six },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.four },
  centeredText: { textAlign: "center" },
  list: { padding: Spacing.three, gap: Spacing.three },
  card: { borderRadius: 4, borderWidth: 1, padding: Spacing.three, gap: Spacing.two },
  cardTitle: {},
  triadWrap: { marginTop: Spacing.one },
  footer: { paddingTop: Spacing.four, paddingBottom: Spacing.six, gap: Spacing.three },
  footerRule: { height: 1, width: "100%" },
});
