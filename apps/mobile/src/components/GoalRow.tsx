import { StyleSheet, Text, View } from "react-native";
import {
  type GoalTone,
  goalAccessibilityLabel,
  goalEffortText,
  goalEstimateText,
  goalPercent,
  goalProgressText,
  goalStatusText,
  goalStatusTone,
} from "@/goals";
import { type Palette, fontSize, radius, spacing, useTheme } from "@/theme";
import type { Goal } from "@/types";
import { ProgressBar } from "./ProgressBar";

function toneColor(tone: GoalTone, c: Palette) {
  if (tone === "success") return c.income;
  if (tone === "primary") return c.primary;
  if (tone === "warning") return c.warning;
  return c.textMuted;
}

/** Objectif d'épargne en lecture seule (la gestion se fait sur le Web). */
export function GoalRow({ goal: g }: { goal: Goal }) {
  const c = useTheme();
  const tone = goalStatusTone(g.status);
  const percent = goalPercent(g.progressBp);
  const effort = goalEffortText(g);
  const estimate = g.status === "reached" ? null : goalEstimateText(g.estimatedMonth);
  return (
    <View
      style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={goalAccessibilityLabel(g)}
      accessibilityValue={{ min: 0, max: 100, now: Number(percent > 100n ? 100n : percent) }}
      testID={`objectif-${g.name}`}
    >
      <View style={styles.top}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
          {g.name}
        </Text>
        <Text style={[styles.status, { color: toneColor(tone, c) }]}>
          {tone === "warning" ? "◷ " : tone === "success" ? "✓ " : tone === "primary" ? "↗ " : ""}
          {goalStatusText(g.status)}
        </Text>
      </View>
      <ProgressBar
        basisPoints={g.progressBp}
        color={tone === "neutral" ? c.primary : toneColor(tone, c)}
      />
      <View style={styles.top}>
        <Text style={[styles.figures, styles.flex, { color: c.textMuted }]}>
          {goalProgressText(g)}
        </Text>
        <Text style={[styles.figures, { color: c.textMuted }]}>{`${percent} %`}</Text>
      </View>
      {effort ? <Text style={[styles.sub, { color: c.text }]}>{effort}</Text> : null}
      {estimate ? <Text style={[styles.sub, { color: c.textMuted }]}>{estimate}</Text> : null}
      {g.accountUnavailable ? (
        <Text style={[styles.sub, { color: c.warning }]}>
          Compte lié indisponible : choisis-en un autre sur le Web
        </Text>
      ) : (
        <Text style={[styles.sub, { color: c.textMuted }]} numberOfLines={1}>
          {g.accountName ? `Compte lié : ${g.accountName}` : "Montant saisi à la main"}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: radius.lg, borderWidth: 1, padding: spacing[4], gap: spacing[2] },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  flex: { flex: 1 },
  name: { flex: 1, fontSize: fontSize.base, fontWeight: "500" },
  status: { fontSize: fontSize.sm, fontWeight: "600" },
  figures: { fontSize: fontSize.sm, fontVariant: ["tabular-nums"] },
  sub: { fontSize: fontSize.sm },
});
