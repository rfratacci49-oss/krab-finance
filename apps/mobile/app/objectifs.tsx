import { useTRPC } from "@krab/api-client";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo } from "react";
import { FlatList, RefreshControl, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { GoalRow } from "@/components/GoalRow";
import { ScreenHeader } from "@/components/ScreenHeader";
import { EmptyState, ErrorState, LoadingState } from "@/components/StateViews";
import { activeGoals } from "@/goals";
import { spacing, useTheme } from "@/theme";

/** Tous les objectifs d'épargne actifs, en lecture seule (gestion sur le Web). */
export default function Goals() {
  const c = useTheme();
  const trpc = useTRPC();
  const query = useQuery(trpc.goal.list.queryOptions());
  const goals = useMemo(() => activeGoals(query.data?.goals ?? []), [query.data]);

  let empty;
  if (query.isPending) empty = <LoadingState label="Chargement des objectifs…" />;
  else if (query.isError)
    empty = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  else
    empty = (
      <EmptyState
        title="Aucun objectif d'épargne"
        message="Crée tes objectifs depuis l'application Web : leur progression apparaîtra ici."
      />
    );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScreenHeader
        title="Objectifs"
        right={
          <Button
            label="Fermer"
            variant="ghost"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            accessibilityLabel="Revenir aux soldes"
            testID="fermer-objectifs"
          />
        }
      />
      <FlatList
        testID="liste-objectifs"
        data={goals}
        keyExtractor={(g) => g.id}
        renderItem={({ item }) => <GoalRow goal={item} />}
        ListEmptyComponent={empty}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
        }
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: spacing[5], paddingBottom: spacing[8], gap: spacing[2] },
});
