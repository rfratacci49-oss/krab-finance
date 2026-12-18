import type { UseQueryResult } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { activeGoals } from "@/goals";
import { fontSize, radius, spacing, useTheme } from "@/theme";
import type { GoalList } from "@/types";
import { Button } from "./Button";
import { GoalRow } from "./GoalRow";
import { ErrorState } from "./StateViews";

/** Au-delà, l'onglet Soldes renvoie vers l'écran dédié. */
export const GOALS_PREVIEW = 3;

/** Section « Objectifs » de l'onglet Soldes : aperçu en lecture seule. */
export function GoalsSection({ query }: { query: UseQueryResult<GoalList, unknown> }) {
  const c = useTheme();
  const goals = activeGoals(query.data?.goals ?? []);

  let content;
  if (query.isPending)
    content = (
      <ActivityIndicator
        color={c.primary}
        style={styles.loading}
        accessibilityLabel="Chargement des objectifs"
      />
    );
  else if (query.isError)
    content = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  else if (goals.length === 0)
    content = (
      <Text style={[styles.empty, { color: c.textMuted }]} testID="objectifs-vide">
        Aucun objectif d'épargne. Crée-les depuis l'application Web pour suivre ici leur
        progression.
      </Text>
    );
  else
    content = (
      <>
        {goals.slice(0, GOALS_PREVIEW).map((g) => (
          <GoalRow key={g.id} goal={g} />
        ))}
        {goals.length > GOALS_PREVIEW ? (
          <Button
            label={`Voir les ${goals.length} objectifs`}
            variant="ghost"
            onPress={() => router.push("/objectifs")}
            accessibilityHint="Ouvre la liste complète des objectifs"
            testID="voir-objectifs"
          />
        ) : null}
      </>
    );

  return (
    <View style={styles.section} testID="objectifs">
      <Text style={[styles.title, { color: c.textMuted }]} accessibilityRole="header">
        Objectifs
      </Text>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing[2], marginTop: spacing[4] },
  title: { fontSize: fontSize.sm, fontWeight: "600", textTransform: "uppercase" },
  loading: { paddingVertical: spacing[4] },
  empty: { fontSize: fontSize.sm, paddingVertical: spacing[2], borderRadius: radius.lg },
});
