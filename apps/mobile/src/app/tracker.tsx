import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/constants/theme";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";

type Status = "saved" | "applied" | "responded" | "interview" | "offer" | "rejected";

interface Entry {
  id: string;
  jobId: string;
  title: string;
  companyName: string | null;
  resumeVersion: string | null;
  status: Status;
  appliedAt: string | null;
  lastUpdateAt: string;
  applyUrl: string | null;
  /** YYYY-MM-DD, from the posting's closing date or set by the user. */
  deadline: string | null;
  /** YYYY-MM-DD the user plans to follow up. */
  followUpOn: string | null;
}

const SECTIONS: { status: Status; label: string }[] = [
  { status: "interview", label: "Interview" },
  { status: "offer", label: "Offer" },
  { status: "responded", label: "Responded" },
  { status: "applied", label: "Applied" },
  { status: "saved", label: "Saved" },
  { status: "rejected", label: "Rejected" },
];

const NEXT_STATUSES: { status: Status; label: string }[] = [
  { status: "responded", label: "Responded" },
  { status: "interview", label: "Interview" },
  { status: "offer", label: "Offer" },
  { status: "rejected", label: "Rejected" },
];

function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
}

function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

function today(): string {
  return isoDate(0);
}

/** Days from today to a YYYY-MM-DD date (negative = past). */
function daysUntil(date: string): number {
  return Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${today()}T00:00:00`).getTime()) / (1000 * 60 * 60 * 24));
}

function friendlyDate(date: string): string {
  const days = daysUntil(date);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days (${date})` : `${-days} days ago (${date})`;
}

function csvCell(value: string | null): string {
  const v = value ?? "";
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const STATUS_LABELS: Record<Status, string> = {
  saved: "Saved",
  applied: "Applied",
  responded: "Responded",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

// Opens cleanly in Excel or Google Sheets (File > Import).
function toCsv(entries: Entry[]): string {
  const header = ["Job title", "Company", "Status", "Applied on", "Interview stage reached", "Deadline", "Follow-up date", "Last update", "Resume", "Link"];
  const rows = entries.map((e) => [
    e.title,
    e.companyName,
    STATUS_LABELS[e.status],
    e.appliedAt ? e.appliedAt.slice(0, 10) : null,
    e.status === "interview" || e.status === "offer" ? "Yes" : "No",
    e.deadline,
    e.followUpOn,
    e.lastUpdateAt.slice(0, 10),
    e.resumeVersion,
    e.applyUrl,
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

function followUpDraft(entry: Entry): string {
  const applied = entry.appliedAt ? new Date(entry.appliedAt).toLocaleDateString() : "recently";
  return `Hi ${entry.companyName ?? "there"} team, I wanted to follow up on my application for the ${entry.title} role, submitted ${applied}. I remain very interested in the opportunity and would welcome the chance to discuss further. Thank you for your time.`;
}

export default function TrackerScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session!.user.id;

  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("applications")
      .select("id, job_id, resume_id, status, applied_at, last_update_at, deadline, follow_up_on, jobs(title, apply_url, companies(name)), resumes(version_name)")
      .eq("user_id", userId)
      .order("last_update_at", { ascending: false });

    const rows: Entry[] = (data ?? []).map((a) => {
      const job = Array.isArray(a.jobs) ? a.jobs[0] : a.jobs;
      const resume = Array.isArray(a.resumes) ? a.resumes[0] : a.resumes;
      const company = job ? (Array.isArray(job.companies) ? job.companies[0] : job.companies) : null;
      return {
        id: a.id,
        jobId: a.job_id,
        title: (job as { title?: string } | null)?.title ?? "Unknown role",
        companyName: (company as { name: string | null } | null)?.name ?? null,
        resumeVersion: (resume as { version_name?: string } | null)?.version_name ?? null,
        status: a.status as Status,
        appliedAt: a.applied_at,
        lastUpdateAt: a.last_update_at,
        applyUrl: (job as { apply_url?: string } | null)?.apply_url ?? null,
        deadline: a.deadline,
        followUpOn: a.follow_up_on,
      };
    });
    setEntries(rows);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateStatus(entry: Entry, status: Status) {
    await supabase.from("applications").update({ status, last_update_at: new Date().toISOString() }).eq("id", entry.id);
    setExpandedId(null);
    void load();
  }

  async function setFollowUp(entry: Entry, date: string | null) {
    await supabase.from("applications").update({ follow_up_on: date, last_update_at: new Date().toISOString() }).eq("id", entry.id);
    void load();
  }

  async function exportCsv() {
    if (!entries || entries.length === 0) return;
    const csv = toCsv(entries);
    const filename = `sperova-applications-${today()}.csv`;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      await Share.share({ title: filename, message: csv });
    }
  }

  async function copyFollowUp(entry: Entry) {
    await Clipboard.setStringAsync(followUpDraft(entry));
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  const applied = entries?.filter((e) => e.status !== "saved") ?? [];
  const responses = entries?.filter((e) => e.status === "responded" || e.status === "interview" || e.status === "offer") ?? [];
  const active = entries?.filter((e) => e.status !== "rejected" && e.status !== "offer") ?? [];
  const followUpsDue = active.filter((e) => e.followUpOn && daysUntil(e.followUpOn) <= 0);
  // Saved-but-not-applied jobs whose posting closes soon.
  const closingSoon = active.filter((e) => e.status === "saved" && e.deadline && daysUntil(e.deadline) >= 0 && daysUntil(e.deadline) <= 7);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <ThemedText type="subtitle">Tracker</ThemedText>
        <View style={styles.headerLinks}>
          {entries && entries.length > 0 ? (
            <Pressable onPress={() => void exportCsv()} hitSlop={12}>
              <ThemedText type="link" themeColor="textSecondary">
                Export CSV
              </ThemedText>
            </Pressable>
          ) : null}
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <ThemedText type="link" themeColor="textSecondary">
              Back
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {entries === null ? (
        <ActivityIndicator style={styles.loading} color={theme.accent} />
      ) : entries.length === 0 ? (
        <View style={styles.centered}>
          <ThemedText type="default" themeColor="textSecondary" style={styles.centeredText}>
            Nothing tracked yet. Apply to something from today's brief and it'll show up here.
          </ThemedText>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.baseRateCard, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}>
            <ThemedText type="default">
              {applied.length} application{applied.length === 1 ? "" : "s"} · {responses.length} response{responses.length === 1 ? "" : "s"}.
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Typical is 1 response per 6 to 10 applications.
            </ThemedText>
          </View>

          {followUpsDue.length > 0 || closingSoon.length > 0 ? (
            <View style={[styles.baseRateCard, { backgroundColor: theme.backgroundElement, borderColor: theme.caution }]}>
              <ThemedText type="smallBold">Needs attention</ThemedText>
              {followUpsDue.map((e) => (
                <ThemedText key={`f-${e.id}`} type="small">
                  Follow up with {e.companyName ?? "the employer"} about {e.title} -- due {friendlyDate(e.followUpOn!)}.
                </ThemedText>
              ))}
              {closingSoon.map((e) => (
                <ThemedText key={`d-${e.id}`} type="small">
                  {e.title} at {e.companyName ?? "this company"} closes {friendlyDate(e.deadline!)} -- you saved it but haven't applied.
                </ThemedText>
              ))}
            </View>
          ) : null}

          {SECTIONS.map(({ status, label }) => {
            const sectionEntries = entries.filter((e) => e.status === status);
            if (sectionEntries.length === 0) return null;
            return (
              <View key={status} style={styles.section}>
                <ThemedText type="code" themeColor="textSecondary" style={styles.sectionTitle}>
                  {label.toUpperCase()} ({sectionEntries.length})
                </ThemedText>
                {sectionEntries.map((entry) => {
                  const showNudge = entry.status === "applied" && entry.appliedAt && daysSince(entry.appliedAt) >= 7;
                  const isExpanded = expandedId === entry.id;
                  return (
                    <View key={entry.id} style={[styles.entryCard, { backgroundColor: theme.backgroundElement, borderColor: theme.rule }]}>
                      <ThemedText type="smallBold">{entry.title}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {entry.companyName ?? "Unknown company"}
                        {entry.resumeVersion ? ` · Resume: ${entry.resumeVersion}` : ""}
                      </ThemedText>
                      {entry.deadline ? (
                        <ThemedText
                          type="small"
                          style={{ color: daysUntil(entry.deadline) <= 7 && daysUntil(entry.deadline) >= 0 ? theme.caution : theme.textSecondary }}
                        >
                          {daysUntil(entry.deadline) < 0 ? `Closed ${friendlyDate(entry.deadline)}` : `Deadline ${friendlyDate(entry.deadline)}`}
                        </ThemedText>
                      ) : null}
                      {status !== "rejected" && status !== "offer" ? (
                        <View style={styles.followRow}>
                          <ThemedText
                            type="small"
                            style={{ color: entry.followUpOn && daysUntil(entry.followUpOn) <= 0 ? theme.caution : theme.textSecondary }}
                          >
                            {entry.followUpOn ? `Follow up ${friendlyDate(entry.followUpOn)}` : "No follow-up set"}
                          </ThemedText>
                          <Pressable onPress={() => setFollowUp(entry, isoDate(3))} hitSlop={6}>
                            <ThemedText type="small" style={{ color: theme.accent }}>
                              +3 days
                            </ThemedText>
                          </Pressable>
                          <Pressable onPress={() => setFollowUp(entry, isoDate(7))} hitSlop={6}>
                            <ThemedText type="small" style={{ color: theme.accent }}>
                              +1 week
                            </ThemedText>
                          </Pressable>
                          {entry.followUpOn ? (
                            <Pressable onPress={() => setFollowUp(entry, null)} hitSlop={6}>
                              <ThemedText type="small" themeColor="textSecondary">
                                Clear
                              </ThemedText>
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}

                      {showNudge ? (
                        <View style={[styles.nudge, { borderColor: theme.rule }]}>
                          <ThemedText type="small">
                            {daysSince(entry.appliedAt!)} days since you applied. Here's a follow-up message you could send.
                          </ThemedText>
                          <Pressable onPress={() => copyFollowUp(entry)}>
                            <ThemedText type="link" style={{ color: theme.accent }}>
                              {copiedId === entry.id ? "Copied" : "Copy follow-up message"}
                            </ThemedText>
                          </Pressable>
                        </View>
                      ) : null}

                      {status !== "rejected" ? (
                        <Pressable onPress={() => setExpandedId(isExpanded ? null : entry.id)}>
                          <ThemedText type="link" themeColor="textSecondary">
                            {isExpanded ? "Cancel" : "Update status"}
                          </ThemedText>
                        </Pressable>
                      ) : null}
                      {isExpanded ? (
                        <View style={styles.statusRow}>
                          {NEXT_STATUSES.map((n) => (
                            <Pressable
                              key={n.status}
                              onPress={() => updateStatus(entry, n.status)}
                              style={[styles.statusChip, { borderColor: theme.rule }]}
                            >
                              <ThemedText type="small">{n.label}</ThemedText>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            );
          })}
        </ScrollView>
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
  headerLinks: { flexDirection: "row", gap: Spacing.three },
  followRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.three },
  loading: { marginTop: Spacing.six },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.four },
  centeredText: { textAlign: "center" },
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  baseRateCard: { borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: 2 },
  section: { gap: Spacing.two },
  sectionTitle: { letterSpacing: 0.5, fontSize: 11 },
  entryCard: { borderWidth: 1, borderRadius: 4, padding: Spacing.three, gap: Spacing.one },
  nudge: { borderTopWidth: 1, marginTop: Spacing.one, paddingTop: Spacing.one, gap: Spacing.half },
  statusRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two, marginTop: Spacing.one },
  statusChip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.two, paddingVertical: Spacing.one },
});
