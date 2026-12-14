import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { ThemedText } from "@/components/themed-text";
import { Triad } from "@/components/triad";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
import { computeReadiness } from "@/lib/readiness";
import { extractTrustReasons } from "@/lib/trust-reasons";
import { CATEGORY_LABELS, computeEligibility, type Eligibility, type JobCategory } from "@/lib/eligibility";
import {
  closesLabel,
  deadlineText,
  employmentLabel,
  postedLabel,
  salaryText as formatSalary,
  seniorityLabel,
  sourceLabel,
  verificationReason,
  verificationStatus,
} from "@/lib/job-facts";
import { computeSkillsGap, type LearningResource, type SkillGap, type SkillMatch, type TaxonomySkill } from "@/lib/skills-gap";

interface JobDetail {
  id: string;
  title: string;
  description: string;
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
  employmentType: string | null;
  category: JobCategory | null;
  postedAt: string | null;
  expiresAt: string | null;
  source: string;
}

type ApplyState = "idle" | "asking";

// A week after applying is the usual point to send a polite follow-up; the
// tracker surfaces it as due on that date.
function followUpDefault(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

export default function JobDetailScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const { id, similarity } = useLocalSearchParams<{ id: string; similarity?: string }>();
  const userId = session!.user.id;

  const [job, setJob] = useState<JobDetail | null>(null);
  const [matched, setMatched] = useState<SkillMatch[]>([]);
  const [gaps, setGaps] = useState<SkillGap[]>([]);
  const [readiness, setReadiness] = useState<{ pct: number; reasons: string[] }>({ pct: 0, reasons: [] });
  const [eligibility, setEligibility] = useState<Eligibility | null>(null);
  const [primaryResumeId, setPrimaryResumeId] = useState<string | null>(null);
  const [applyState, setApplyState] = useState<ApplyState>("idle");
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErrorText(null);

    const [{ data: jobRow, error: jobError }, { data: profileRow }, { data: taxonomy }, { data: resources }, { data: resumeRow }, { data: appRow }] =
      await Promise.all([
        supabase
          .from("jobs")
          .select(
            "id, title, description, location, is_remote, country, seniority, salary_min, salary_max, salary_currency, apply_url, trust_score, trust_reasons, remote_scope, remote_countries, eligibility_evidence, employment_type, category, posted_at, expires_at, source, companies(name)",
          )
          .eq("id", id)
          .single(),
        supabase.from("profiles").select("seniority, country, country_code, salary_min, currency, skills").eq("user_id", userId).maybeSingle(),
        supabase.from("skills").select("id, canonical_name, aliases"),
        supabase.from("learning_resources").select("skill_id, title, provider, url, minutes"),
        supabase.from("resumes").select("id").eq("user_id", userId).eq("is_primary", true).maybeSingle(),
        supabase.from("applications").select("status").eq("user_id", userId).eq("job_id", id).maybeSingle(),
      ]);

    if (jobError || !jobRow) {
      setErrorText(jobError?.message ?? "Couldn't load this job.");
      return;
    }

    const company = Array.isArray(jobRow.companies) ? jobRow.companies[0] : jobRow.companies;
    const detail: JobDetail = {
      id: jobRow.id,
      title: jobRow.title,
      description: jobRow.description ?? "",
      companyName: (company as { name: string | null } | null)?.name ?? null,
      location: jobRow.location,
      isRemote: jobRow.is_remote,
      country: jobRow.country,
      seniority: jobRow.seniority,
      salaryMin: jobRow.salary_min,
      salaryMax: jobRow.salary_max,
      salaryCurrency: jobRow.salary_currency,
      applyUrl: jobRow.apply_url,
      trustScore: jobRow.trust_score,
      trustReasons: extractTrustReasons(jobRow.trust_reasons),
      employmentType: jobRow.employment_type,
      category: jobRow.category as JobCategory | null,
      postedAt: jobRow.posted_at,
      expiresAt: jobRow.expires_at,
      source: jobRow.source,
    };
    setJob(detail);
    setEligibility(
      computeEligibility(
        { remoteScope: jobRow.remote_scope, remoteCountries: jobRow.remote_countries ?? [], eligibilityEvidence: jobRow.eligibility_evidence },
        profileRow?.country_code ?? null,
        profileRow?.country ?? null,
      ),
    );
    setPrimaryResumeId(resumeRow?.id ?? null);
    setApplyStatus(appRow?.status ?? null);

    const profileSkills: string[] = Array.isArray(profileRow?.skills) ? (profileRow!.skills as string[]) : [];
    const taxonomySkills: TaxonomySkill[] = (taxonomy ?? []).map((s) => ({
      id: s.id,
      canonicalName: s.canonical_name,
      aliases: s.aliases ?? [],
    }));
    const learningResources: LearningResource[] = (resources ?? []).map((r) => ({
      skillId: r.skill_id,
      title: r.title,
      provider: r.provider,
      url: r.url,
      minutes: r.minutes,
    }));
    const gap = computeSkillsGap(detail.description, profileSkills, taxonomySkills, learningResources);
    setMatched(gap.matched);
    setGaps(gap.gaps);

    setReadiness(
      computeReadiness(
        {
          seniority: detail.seniority,
          isRemote: detail.isRemote,
          country: detail.country,
          location: detail.location,
          salaryMax: detail.salaryMax,
          salaryCurrency: detail.salaryCurrency,
        },
        profileRow
          ? { seniority: profileRow.seniority, country: profileRow.country, salaryMin: profileRow.salary_min, currency: profileRow.currency }
          : null,
      ),
    );
  }, [id, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function recordApplication(status: "applied" | "saved") {
    const { data: existing } = await supabase.from("applications").select("id").eq("user_id", userId).eq("job_id", id).maybeSingle();
    if (existing) {
      await supabase
        .from("applications")
        .update({
          status,
          applied_at: status === "applied" ? new Date().toISOString() : null,
          follow_up_on: status === "applied" ? followUpDefault() : null,
          last_update_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
    } else {
      await supabase.from("applications").insert({
        user_id: userId,
        job_id: id,
        resume_id: primaryResumeId,
        status,
        applied_at: status === "applied" ? new Date().toISOString() : null,
        follow_up_on: status === "applied" ? followUpDefault() : null,
        // Carry the posting's own closing date into the tracker.
        deadline: job?.expiresAt ? job.expiresAt.slice(0, 10) : null,
      });
    }
    setApplyStatus(status);
    setApplyState("idle");
  }

  async function onApplyPress() {
    if (!job) return;
    await WebBrowser.openBrowserAsync(job.applyUrl);
    setApplyState("asking");
  }

  if (errorText) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <View style={styles.centered}>
          <ThemedText type="small" style={{ color: theme.gap, textAlign: "center" }}>
            {errorText}
          </ThemedText>
          <Pressable onPress={() => router.back()} style={{ marginTop: Spacing.three }}>
            <ThemedText type="link" themeColor="textSecondary">
              Back
            </ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!job) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <ActivityIndicator style={styles.loading} color={theme.accent} />
      </SafeAreaView>
    );
  }

  const salaryText = formatSalary(job.salaryMin, job.salaryMax, job.salaryCurrency);
  const closes = closesLabel(job.expiresAt);
  const status = eligibility ? verificationStatus(job.trustScore, eligibility) : "partial";
  const matchPct = similarity ? Math.round(Number(similarity) * 100) : 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <ThemedText type="link" themeColor="textSecondary">
            Back
          </ThemedText>
        </Pressable>

        <View>
          <ThemedText type="subtitle">{job.title}</ThemedText>
          <ThemedText type="default" themeColor="textSecondary">
            {job.companyName ?? "Unknown company"}
            {job.isRemote ? " · Remote" : job.location ? ` · ${job.location}` : ""}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {salaryText}
          </ThemedText>
        </View>

        <Triad
          matchPct={matchPct}
          trustScore={job.trustScore}
          trustReasons={job.trustReasons}
          readinessPct={readiness.pct}
          readinessReasons={readiness.reasons}
        />

        <Panel title="Details" theme={theme}>
          {eligibility ? (
            <View style={styles.chipRow}>
              <View style={[styles.dot, { backgroundColor: status === "verified" ? theme.verified : status === "excluded" ? theme.gap : theme.caution }]} />
              <ThemedText type="small">{verificationReason(job.trustScore, eligibility)}</ThemedText>
            </View>
          ) : null}
          <Fact label="Category" value={job.category ? CATEGORY_LABELS[job.category] : "Other"} />
          <Fact label="Type" value={employmentLabel(job.employmentType)} />
          <Fact label="Level" value={seniorityLabel(job.seniority)} />
          <Fact label="Salary" value={salaryText} />
          <Fact label="Posted" value={postedLabel(job.postedAt) ?? "Not disclosed"} />
          <Fact label="Deadline" value={closes ? `${deadlineText(job.expiresAt)} (${closes.toLowerCase()})` : deadlineText(job.expiresAt)} />
          <Pressable onPress={() => WebBrowser.openBrowserAsync(job.applyUrl)}>
            <ThemedText type="small" style={{ color: theme.accent }}>
              Listed on {sourceLabel(job.source)} -- view the original posting
            </ThemedText>
          </Pressable>
        </Panel>

        {eligibility ? (
          <Panel title="Where They Hire" theme={theme}>
            <View style={styles.chipRow}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: eligibility.verdict === "eligible" ? theme.verified : eligibility.verdict === "ineligible" ? theme.gap : theme.caution },
                ]}
              />
              <ThemedText type="smallBold">{eligibility.label}</ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {eligibility.detail}
            </ThemedText>
          </Panel>
        ) : null}

        <Panel title="Your Fit" theme={theme}>
          {matched.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No skills from your profile were found mentioned in this posting.
            </ThemedText>
          ) : (
            matched.map((m) => (
              <View key={m.name} style={styles.chipRow}>
                <View style={[styles.dot, { backgroundColor: theme.verified }]} />
                <ThemedText type="default">{m.name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  -- mentioned in this posting
                </ThemedText>
              </View>
            ))
          )}
        </Panel>

        <Panel title="Your Gaps" theme={theme}>
          {gaps.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No obvious gaps found against the skills this posting mentions.
            </ThemedText>
          ) : (
            gaps.map((g) => (
              <View key={g.name} style={styles.gapRow}>
                <View style={styles.chipRow}>
                  <View style={[styles.dot, { backgroundColor: theme.gap }]} />
                  <ThemedText type="default">{g.name}</ThemedText>
                </View>
                {g.resource ? (
                  <Pressable onPress={() => WebBrowser.openBrowserAsync(g.resource!.url)} style={styles.resourceLink}>
                    <ThemedText type="small" style={{ color: theme.accent }}>
                      {g.resource.title}
                      {g.resource.minutes ? ` -- free, ~${Math.round(g.resource.minutes / 60)}h` : " -- free"}
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>
            ))
          )}
        </Panel>

        <Panel title="Get Ready" theme={theme}>
          <ThemedText type="small" themeColor="textSecondary">
            Practice interview prep for this role is coming soon.
          </ThemedText>
        </Panel>

        {applyState === "asking" ? (
          <View style={[styles.askCard, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}>
            <ThemedText type="smallBold">Did you apply?</ThemedText>
            <View style={styles.askRow}>
              <Pressable onPress={() => recordApplication("applied")} style={[styles.askButton, { backgroundColor: theme.accent }]}>
                <ThemedText type="smallBold" style={styles.askButtonText}>
                  Yes
                </ThemedText>
              </Pressable>
              <Pressable onPress={() => setApplyState("idle")} style={[styles.askButton, styles.askButtonSecondary, { borderColor: theme.rule }]}>
                <ThemedText type="smallBold">Not yet</ThemedText>
              </Pressable>
              <Pressable onPress={() => setApplyState("idle")} style={[styles.askButton, styles.askButtonSecondary, { borderColor: theme.rule }]}>
                <ThemedText type="smallBold">Changed my mind</ThemedText>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.applyBar, { borderTopColor: theme.rule, backgroundColor: theme.background }]}>
        <Pressable onPress={onApplyPress} style={[styles.applyButton, { backgroundColor: theme.accent }]}>
          <ThemedText type="smallBold" style={styles.askButtonText}>
            {applyStatus === "applied" ? "Applied -- Apply again" : "Apply"}
          </ThemedText>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.factRow}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.factLabel}>
        {label}
      </ThemedText>
      <ThemedText type="small" style={styles.factValue}>
        {value}
      </ThemedText>
    </View>
  );
}

function Panel({ title, theme, children }: { title: string; theme: ReturnType<typeof useTheme>; children: React.ReactNode }) {
  return (
    <View style={[styles.panel, { borderColor: theme.rule }]}>
      <ThemedText type="code" themeColor="textSecondary" style={styles.panelTitle}>
        {title.toUpperCase()}
      </ThemedText>
      <View style={styles.panelBody}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: Spacing.four, gap: Spacing.four, paddingBottom: Spacing.six * 2 },
  loading: { marginTop: Spacing.six },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.four },
  panel: { borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: Spacing.two },
  panelTitle: { letterSpacing: 0.5, fontSize: 11 },
  panelBody: { gap: Spacing.two },
  chipRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, flexWrap: "wrap" },
  gapRow: { gap: Spacing.one },
  factRow: { flexDirection: "row", gap: Spacing.three },
  factLabel: { width: 72 },
  factValue: { flex: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  resourceLink: { marginLeft: Spacing.four },
  applyBar: { borderTopWidth: 1, padding: Spacing.three },
  applyButton: { borderRadius: 12, paddingVertical: Spacing.three, alignItems: "center" },
  askButtonText: { color: "#ffffff" },
  askCard: { borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: Spacing.two },
  askRow: { flexDirection: "row", gap: Spacing.two, flexWrap: "wrap" },
  askButton: { borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  askButtonSecondary: { backgroundColor: "transparent", borderWidth: 1 },
});
