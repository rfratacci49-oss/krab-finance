import { useTRPC } from "@krab/api-client";
import { divideRoundHalfEven, formatMoney, nextMonth, previousMonth } from "@krab/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactElement, useMemo, useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ProgressBar } from "@/components/ProgressBar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Snackbar, useSnackbar } from "@/components/Snackbar";
import { EmptyState, ErrorState, LoadingState } from "@/components/StateViews";
import { UpcomingSection } from "@/components/UpcomingSection";
import { currentMonth, formatMonth } from "@/dates";
import { type Palette, fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { BudgetLine } from "@/types";

const GROUPS = [
  { group: "variable", title: "Dépenses variables" },
  { group: "fixed", title: "Charges fixes" },
  { group: "savings", title: "Épargne" },
] as const;

/**
 * US-8.4 : reste à dépenser du mois et avancement des enveloppes (hors revenus).
 * EPIC 9 : échéances récurrentes du mois, à valider ou ignorer.
 */
export default function Budgets() {
  const c = useTheme();
  const trpc = useTRPC();
  const [month, setMonth] = useState(currentMonth);
  const queryClient = useQueryClient();
  const snackbar = useSnackbar();
  const budget = useQuery(trpc.budget.get.queryOptions({ month }));
  const refresh = () => {
    void budget.refetch();
    void queryClient.invalidateQueries({ queryKey: trpc.recurring.pathKey() });
  };

  const sections = useMemo(() => {
    const lines = budget.data?.lines ?? [];
    return GROUPS.map(({ group, title }) => ({
      title,
      data: lines.filter((l) => l.group === group),
    })).filter((s) => s.data.length > 0);
  }, [budget.data]);

  const isCurrent = month === currentMonth();
  const summary = budget.data?.summary;

  let body: ReactElement | null = null;
  if (budget.isPending) body = <LoadingState label="Chargement du budget…" />;
  else if (budget.isError)
    body = <ErrorState error={budget.error} onRetry={() => void budget.refetch()} />;
  else if (!budget.data)
    body = (
      <EmptyState
        title={`Pas de budget pour ${formatMonth(month)}`}
        message="Prépare ce mois depuis l'application Web (tu peux reprendre le mois précédent)."
      />
    );
  else if (sections.length === 0)
    body = (
      <EmptyState
        title="Aucune enveloppe ce mois-ci"
        message="Ajoute des lignes de budget depuis l'application Web."
      />
    );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScreenHeader title="Budgets" />
      <View style={styles.monthNav}>
        <NavButton
          symbol="‹"
          label="Mois précédent"
          testID="mois-precedent"
          onPress={() => setMonth(previousMonth)}
        />
        <Pressable
          onPress={() => setMonth(currentMonth())}
          disabled={isCurrent}
          accessibilityRole="button"
          accessibilityLabel={`${formatMonth(month)}${isCurrent ? ", mois en cours" : ". Revenir au mois en cours"}`}
          style={styles.monthLabelBox}
          testID="mois-courant"
        >
          <Text style={[styles.monthLabel, { color: c.text }]}>{formatMonth(month, true)}</Text>
          {isCurrent ? null : (
            <Text style={[styles.monthHint, { color: c.primary }]}>Revenir au mois en cours</Text>
          )}
        </Pressable>
        <NavButton
          symbol="›"
          label="Mois suivant"
          testID="mois-suivant"
          onPress={() => setMonth(nextMonth)}
        />
      </View>
      <SectionList
        testID="liste-budgets"
        sections={body ? [] : sections}
        keyExtractor={(l) => l.id}
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={budget.isRefetching} onRefresh={refresh} />}
        ListHeaderComponent={
          <>
            {summary ? (
              <View
                style={[styles.hero, { backgroundColor: c.surface, borderColor: c.border }]}
                accessible
                accessibilityLabel={`Reste à dépenser : ${formatMoney(summary.leftToSpend)}. Dépenses variables : ${formatMoney(summary.variableConsumed)} dépensés sur ${formatMoney(summary.variablePlanned)} prévus.`}
                testID="reste-a-depenser"
              >
                <Text style={[styles.heroLabel, { color: c.textMuted }]}>Reste à dépenser</Text>
                <Text
                  style={[styles.heroAmount, { color: c.text }]}
                  adjustsFontSizeToFit
                  numberOfLines={1}
                >
                  {formatMoney(summary.leftToSpend)}
                </Text>
                <Text style={[styles.heroSub, { color: c.textMuted }]}>
                  {`${formatMoney(summary.variableConsumed)} dépensés sur ${formatMoney(summary.variablePlanned)} prévus`}
                  {" (dépenses variables)"}
                </Text>
                {summary.unbudgeted > 0n ? (
                  <Text style={[styles.heroSub, { color: c.warning }]}>
                    Hors budget : {formatMoney(summary.unbudgeted)}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {body}
          </>
        }
        renderSectionHeader={({ section }) => (
          <Text style={[styles.sectionTitle, { color: c.textMuted }]} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => <BudgetRow line={item} />}
        ListFooterComponent={<UpcomingSection month={month} showMessage={snackbar.show} />}
        contentContainerStyle={styles.content}
      />
      <Snackbar current={snackbar.current} onHide={snackbar.hide} />
    </SafeAreaView>
  );
}

function NavButton({
  symbol,
  label,
  onPress,
  testID,
}: {
  symbol: string;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [
        styles.navButton,
        { borderColor: c.border, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Text style={[styles.navSymbol, { color: c.text }]}>{symbol}</Text>
    </Pressable>
  );
}

function statusInfo(line: BudgetLine, c: Palette) {
  if (line.status === "over")
    return {
      color: c.danger,
      text: `Dépassé de ${formatMoney(-line.remaining)}`,
      spoken: `dépassé de ${formatMoney(-line.remaining)}`,
    };
  if (line.status === "warning")
    return { color: c.warning, text: "Bientôt épuisé", spoken: "bientôt épuisé" };
  return { color: c.primary, text: null, spoken: null };
}

function BudgetRow({ line }: { line: BudgetLine }) {
  const c = useTheme();
  const percent = divideRoundHalfEven(line.consumedBp, 100n);
  const status = statusInfo(line, c);
  const label = [
    `${line.name} : ${formatMoney(line.consumed)} dépensés sur ${formatMoney(line.available)} prévus`,
    `${percent} %`,
    line.remaining >= 0n ? `reste ${formatMoney(line.remaining)}` : null,
    status.spoken,
  ]
    .filter(Boolean)
    .join(", ");
  const nowValue = Number(percent > 100n ? 100n : percent < 0n ? 0n : percent);
  return (
    <View
      style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: nowValue }}
      testID={`budget-${line.name}`}
    >
      <View style={styles.rowTop}>
        <Text style={[styles.lineName, { color: c.text }]} numberOfLines={1}>
          {line.name}
        </Text>
        <Text style={[styles.percent, { color: status.text ? status.color : c.textMuted }]}>
          {`${percent} %`}
        </Text>
      </View>
      <ProgressBar basisPoints={line.consumedBp} color={status.color} />
      <View style={styles.rowTop}>
        <Text style={[styles.figures, styles.flex, { color: c.textMuted }]}>
          {`${formatMoney(line.consumed)} dépensés sur ${formatMoney(line.available)} prévus`}
        </Text>
        {status.text ? (
          <Text style={[styles.status, { color: status.color }]}>
            {line.status === "over" ? "▲ " : "● "}
            {status.text}
          </Text>
        ) : (
          <Text style={[styles.figures, { color: c.textMuted }]}>
            Reste {formatMoney(line.remaining)}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  // Marge basse : la dernière échéance reste accessible sous le Snackbar.
  content: {
    paddingHorizontal: spacing[5],
    paddingBottom: spacing[10] * 2 + spacing[4],
    gap: spacing[2],
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    paddingHorizontal: spacing[5],
    paddingBottom: spacing[2],
  },
  navButton: {
    width: minTouchTarget,
    height: minTouchTarget,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  navSymbol: { fontSize: fontSize.xl, fontWeight: "600", lineHeight: 26 },
  monthLabelBox: {
    flex: 1,
    alignItems: "center",
    minHeight: minTouchTarget,
    justifyContent: "center",
  },
  monthLabel: { fontSize: fontSize.lg, fontWeight: "600" },
  monthHint: { fontSize: fontSize.xs },
  hero: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing[5],
    gap: spacing[1],
    marginBottom: spacing[2],
  },
  heroLabel: { fontSize: fontSize.sm },
  heroAmount: { fontSize: fontSize["3xl"], fontWeight: "700", fontVariant: ["tabular-nums"] },
  heroSub: { fontSize: fontSize.sm },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    textTransform: "uppercase",
    marginTop: spacing[4],
    marginBottom: spacing[1],
  },
  row: { borderRadius: radius.lg, borderWidth: 1, padding: spacing[4], gap: spacing[2] },
  rowTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing[2],
  },
  lineName: { flex: 1, fontSize: fontSize.base, fontWeight: "500" },
  percent: { fontSize: fontSize.sm, fontWeight: "600", fontVariant: ["tabular-nums"] },
  figures: { fontSize: fontSize.sm, fontVariant: ["tabular-nums"] },
  status: { fontSize: fontSize.sm, fontWeight: "600" },
});
