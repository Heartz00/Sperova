import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { Triad } from "@/components/triad";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
import { computeReadiness, type ReadinessProfile } from "@/lib/readiness";
import { extractTrustReasons } from "@/lib/trust-reasons";
import { CATEGORY_LABELS, computeEligibility, type Eligibility, type JobCategory } from "@/lib/eligibility";
import { closesLabel, employmentLabel, isNew, postedLabel, salaryText, sourceLabel, verificationStatus } from "@/lib/job-facts";

// The matcher returns more than Today shows so the category filter still
// has a full brief to draw from after narrowing.
const MATCH_POOL = 60;
const VERIFIED_SIZE = 15;
const PARTIAL_SIZE = 10;
type CategoryFilter = JobCategory | "all";
const CATEGORY_FILTERS: CategoryFilter[] = ["all", "ai_ml", "data", "software"];

interface JobCard {
  id: string;
  title: string;
  companyName: string | null;
  location: string | null;
  isRemote: boolean;
  country: string | null;
  seniority: string | null;
  employmentType: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  postedAt: string | null;
  expiresAt: string | null;
  source: string;
  trustScore: number | null;
  trustReasons: string[];
  similarity: number;
  category: JobCategory | null;
  eligibility: Eligibility;
}

interface ProfileSignals extends ReadinessProfile {
  remotePref: string | null;
  targetRoles: string[];
}

export default function TodayScreen() {
  const theme = useTheme();
  const { session, signOut } = useAuth();
  const [jobs, setJobs] = useState<JobCard[] | null>(null);
  const [profile, setProfile] = useState<ProfileSignals | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  const load = useCallback(async () => {
    setErrorText(null);

    const { data: profileRow } = await supabase
      .from("profiles")
      .select("seniority, country, country_code, remote_pref, salary_min, currency, target_roles")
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
      p_limit: MATCH_POOL,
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
        "id, title, location, is_remote, country, seniority, employment_type, salary_min, salary_max, salary_currency, posted_at, expires_at, source, trust_score, trust_reasons, category, remote_scope, remote_countries, eligibility_evidence, companies(name)",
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
        employmentType: j.employment_type,
        salaryMin: j.salary_min,
        salaryMax: j.salary_max,
        salaryCurrency: j.salary_currency,
        postedAt: j.posted_at,
        expiresAt: j.expires_at,
        source: j.source,
        trustScore: j.trust_score,
        trustReasons: extractTrustReasons(j.trust_reasons),
        similarity: m.similarity,
        category: j.category as JobCategory | null,
        eligibility: computeEligibility(
          { remoteScope: j.remote_scope, remoteCountries: j.remote_countries ?? [], eligibilityEvidence: j.eligibility_evidence },
          profileRow?.country_code ?? null,
          profileRow?.country ?? null,
        ),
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

  // The brief's report structure: verified opportunities first, partially
  // verified ones in their own section, anything not open to the user out.
  const sections = useMemo(() => {
    const pool = (jobs ?? []).filter((j) => categoryFilter === "all" || j.category === categoryFilter);
    const verified = pool.filter((j) => verificationStatus(j.trustScore, j.eligibility) === "verified").slice(0, VERIFIED_SIZE);
    const partial = pool.filter((j) => verificationStatus(j.trustScore, j.eligibility) === "partial").slice(0, PARTIAL_SIZE);
    return [
      { key: "verified", title: "Verified for you", hint: "Credible postings that confirm they hire where you live.", data: verified },
      { key: "partial", title: "Partially verified", hint: "Worth a look, but check eligibility or the employer before applying.", data: partial },
    ].filter((s) => s.data.length > 0);
  }, [jobs, categoryFilter]);

  const verifiedCount = sections.find((s) => s.key === "verified")?.data.length ?? 0;
  const newCount = sections.reduce((n, s) => n + s.data.filter((j) => isNew(j.postedAt)).length, 0);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <ThemedText type="subtitle">Today</ThemedText>
          {sections.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {verifiedCount} verified for you{newCount > 0 ? ` · ${newCount} new in the last day` : ""}.
            </ThemedText>
          ) : null}
        </View>
        <View style={styles.headerLinks}>
          <Pressable onPress={() => router.push("/digest")}>
            <ThemedText type="link" themeColor="textSecondary">
              Digest
            </ThemedText>
          </Pressable>
          <Pressable onPress={() => router.push("/market")}>
            <ThemedText type="link" themeColor="textSecondary">
              Market
            </ThemedText>
          </Pressable>
          <Pressable onPress={() => router.push("/tracker")}>
            <ThemedText type="link" themeColor="textSecondary">
              Tracker
            </ThemedText>
          </Pressable>
          <Pressable onPress={() => void signOut()}>
            <ThemedText type="link" themeColor="textSecondary">
              Sign out
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {jobs && jobs.length > 0 ? (
        <View style={styles.filters}>
          {CATEGORY_FILTERS.map((c) => (
            <FilterChip
              key={c}
              label={c === "all" ? "All" : CATEGORY_LABELS[c]}
              selected={categoryFilter === c}
              onPress={() => setCategoryFilter(c)}
              theme={theme}
            />
          ))}
        </View>
      ) : null}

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
      ) : sections.length === 0 ? (
        <View style={styles.centered}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.centeredText}>
            No matches in this category today. Sperova only shows roles that can hire where you live -- fewer, but real.
          </ThemedText>
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(j) => j.id}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <ThemedText type="code" themeColor="textSecondary" style={styles.sectionTitle}>
                {section.title.toUpperCase()} ({section.data.length})
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {section.hint}
              </ThemedText>
            </View>
          )}
          ListFooterComponent={
            <View style={styles.footer}>
              <View style={[styles.footerRule, { backgroundColor: theme.rule }]} />
              <ThemedText type="small" themeColor="textSecondary" style={styles.centeredText}>
                That's today's brief. Tomorrow's arrives at 8am.
              </ThemedText>
            </View>
          }
          renderItem={({ item }) => {
            const salary = item.salaryMin || item.salaryMax ? salaryText(item.salaryMin, item.salaryMax, item.salaryCurrency) : null;
            const readiness = computeReadiness(item, profile);
            const posted = postedLabel(item.postedAt);
            const closes = closesLabel(item.expiresAt);
            const facts = [
              item.category ? CATEGORY_LABELS[item.category] : null,
              item.employmentType ? employmentLabel(item.employmentType) : null,
              posted,
            ].filter(Boolean);
            return (
              <Pressable
                style={[styles.card, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}
                onPress={() => router.push({ pathname: "/job/[id]", params: { id: item.id, similarity: String(item.similarity) } })}
              >
                <View style={styles.titleRow}>
                  <ThemedText type="smallBold" style={styles.cardTitle}>
                    {item.title}
                  </ThemedText>
                  {isNew(item.postedAt) ? (
                    <ThemedText type="small" style={{ color: theme.accent }}>
                      New
                    </ThemedText>
                  ) : null}
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.companyName ?? "Unknown company"}
                  {item.isRemote ? " · Remote" : item.location ? ` · ${item.location}` : ""}
                  {salary ? ` · ${salary}` : ""}
                </ThemedText>
                <View style={styles.eligibilityRow}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: item.eligibility.verdict === "eligible" ? theme.verified : item.eligibility.verdict === "ineligible" ? theme.gap : theme.caution },
                    ]}
                  />
                  <ThemedText type="small" themeColor="textSecondary">
                    {item.eligibility.label}
                  </ThemedText>
                </View>
                {facts.length > 0 || closes ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {facts.join(" · ")}
                    {closes ? (
                      <ThemedText type="small" style={{ color: theme.caution }}>
                        {facts.length > 0 ? " · " : ""}
                        {closes}
                      </ThemedText>
                    ) : null}
                  </ThemedText>
                ) : null}

                <View style={styles.triadWrap}>
                  <Triad
                    matchPct={Math.round(item.similarity * 100)}
                    trustScore={item.trustScore}
                    trustReasons={item.trustReasons}
                    readinessPct={readiness.pct}
                    readinessReasons={readiness.reasons}
                  />
                </View>
                <ThemedText type="small" themeColor="textSecondary" style={styles.source}>
                  via {sourceLabel(item.source)}
                </ThemedText>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

function FilterChip({
  label,
  selected,
  onPress,
  theme,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        { borderColor: selected ? theme.accent : theme.rule, backgroundColor: selected ? theme.backgroundSelected : "transparent" },
      ]}
    >
      <ThemedText type="small" style={{ color: selected ? theme.accent : theme.textSecondary }}>
        {label}
      </ThemedText>
    </Pressable>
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
    gap: Spacing.three,
  },
  headerText: { flexShrink: 1 },
  headerLinks: { flexDirection: "row", gap: Spacing.three },
  loading: { marginTop: Spacing.six },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.four },
  centeredText: { textAlign: "center" },
  list: { padding: Spacing.three, gap: Spacing.three },
  sectionHeader: { gap: Spacing.half, paddingTop: Spacing.two },
  sectionTitle: { letterSpacing: 0.5, fontSize: 11 },
  card: { borderRadius: 4, borderWidth: 1, padding: Spacing.three, gap: Spacing.two },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: Spacing.two },
  cardTitle: { flexShrink: 1 },
  triadWrap: { marginTop: Spacing.one },
  source: { fontSize: 11 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  eligibilityRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  dot: { width: 8, height: 8, borderRadius: 4 },
  footer: { paddingTop: Spacing.four, paddingBottom: Spacing.six, gap: Spacing.three },
  footerRule: { height: 1, width: "100%" },
});
