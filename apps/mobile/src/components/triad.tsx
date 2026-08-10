import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Modal, Platform, Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Fonts, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

const SEGMENTS = 10;

interface Meter {
  key: "match" | "trust" | "ready";
  label: string;
  score: number; // 0-100
  color: string;
  reasons: string[];
}

interface TriadProps {
  matchPct: number; // 0-100
  trustScore: number | null; // 0-100
  trustReasons: string[];
  readinessPct: number; // 0-100
  readinessReasons: string[];
}

// The signature element (design spec section A.4 / C). Renders identically
// everywhere a job appears -- Today, job detail, tracker -- so this is the
// single source of truth for the Match/Trust/Ready marks. Ten discrete
// segments, never a smooth bar: discrete reads as counted, which is the
// whole point of an "almanac" rather than a marketplace.
export function Triad({ matchPct, trustScore, trustReasons, readinessPct, readinessReasons }: TriadProps) {
  const theme = useTheme();
  const [openSheet, setOpenSheet] = useState<Meter | null>(null);

  const trustColor = trustScore === null ? theme.textSecondary : trustScore >= 70 ? theme.verified : theme.caution;

  const meters: Meter[] = [
    {
      key: "match",
      label: "MATCH",
      score: matchPct,
      color: theme.accent,
      reasons: [`${matchPct}% similarity between your profile and this listing's requirements.`],
    },
    {
      key: "trust",
      label: "TRUST",
      score: trustScore ?? 0,
      color: trustColor,
      reasons: trustReasons.length > 0 ? trustReasons : ["No specific signals recorded for this posting yet."],
    },
    {
      key: "ready",
      label: "READY",
      score: readinessPct,
      color: theme.verified,
      reasons: readinessReasons,
    },
  ];

  return (
    <>
      <View style={styles.row}>
        {meters.map((m) => (
          <MeterBlock key={m.key} meter={m} onPress={() => setOpenSheet(m)} />
        ))}
      </View>

      <Modal visible={openSheet !== null} transparent animationType="fade" onRequestClose={() => setOpenSheet(null)}>
        <Pressable style={styles.backdrop} onPress={() => setOpenSheet(null)}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.background, borderColor: theme.rule }]}>
            {openSheet ? (
              <>
                <View style={styles.sheetHeader}>
                  <ThemedText type="code" style={{ color: openSheet.color }}>
                    {openSheet.label}
                  </ThemedText>
                  <ThemedText type="title" style={[styles.sheetScore, { fontFamily: Fonts.mono }]}>
                    {openSheet.score}
                  </ThemedText>
                </View>
                {openSheet.reasons.map((r, i) => (
                  <View key={i} style={styles.reasonRow}>
                    <View style={[styles.reasonDot, { backgroundColor: theme.rule }]} />
                    <ThemedText type="default" style={styles.reasonText}>
                      {r}
                    </ThemedText>
                  </View>
                ))}
                <Pressable
                  style={[styles.closeButton, { borderColor: theme.rule }]}
                  onPress={() => setOpenSheet(null)}
                >
                  <ThemedText type="smallBold">Close</ThemedText>
                </Pressable>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function MeterBlock({ meter, onPress }: { meter: Meter; onPress: () => void }) {
  const theme = useTheme();
  const fill = useRef(new Animated.Value(0)).current;
  const filled = Math.round((meter.score / 100) * SEGMENTS);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled) return;
      if (reduced) {
        fill.setValue(1);
      } else {
        Animated.timing(fill, { toValue: 1, duration: 400, useNativeDriver: true }).start();
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Pressable
      onPress={onPress}
      style={styles.meterBlock}
      accessibilityRole="button"
      accessibilityLabel={`${meter.label.charAt(0)}${meter.label.slice(1).toLowerCase()} score ${meter.score} out of 100. Tap for details.`}
    >
      <Animated.View style={[styles.segmentRow, { opacity: fill }]}>
        {Array.from({ length: SEGMENTS }).map((_, i) => (
          <View
            key={i}
            style={[
              styles.segment,
              { backgroundColor: i < filled ? meter.color : theme.rule },
            ]}
          />
        ))}
      </Animated.View>
      <View style={styles.meterLabelRow}>
        <ThemedText type="code" themeColor="textSecondary" style={styles.meterLabel}>
          {meter.label}
        </ThemedText>
        <ThemedText type="code" style={[styles.meterScore, { color: meter.color }]}>
          {meter.score}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: Spacing.three },
  meterBlock: { flex: 1, gap: Spacing.half },
  segmentRow: { flexDirection: "row", gap: 2 },
  segment: { flex: 1, height: 6, borderRadius: 1 },
  meterLabelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  meterLabel: { fontSize: 10, letterSpacing: 0.5 },
  meterScore: { fontSize: 13, fontWeight: Platform.select({ android: "700" }) ?? "600" },
  backdrop: { flex: 1, backgroundColor: "rgba(28,27,25,0.5)", justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 0,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sheetScore: { fontSize: 32 },
  reasonRow: { flexDirection: "row", gap: Spacing.two, alignItems: "flex-start" },
  reasonDot: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  reasonText: { flex: 1, lineHeight: 24 },
  closeButton: {
    marginTop: Spacing.two,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.three,
    alignItems: "center",
  },
});
