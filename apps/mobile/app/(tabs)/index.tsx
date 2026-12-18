import { useTRPC } from "@krab/api-client";
import { formatMoney, sum } from "@krab/domain";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS } from "@krab/validation";
import { useQuery } from "@tanstack/react-query";
import { type ReactElement, useMemo } from "react";
import { RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { GoalsSection } from "@/components/GoalsSection";
import { EmptyState, ErrorState, LoadingState } from "@/components/StateViews";
import { ScreenHeader } from "@/components/ScreenHeader";
import { currentMonth, formatMonth } from "@/dates";
import { fontSize, radius, spacing, useTheme } from "@/theme";
import type { Account } from "@/types";

/**
 * US-8.3 : patrimoine total et soldes des comptes, groupés par type ; solde prévu fin de mois (EPIC 9) ;
 * objectifs d'épargne en lecture seule, sous les comptes.
 */
export default function Balances() {
  const c = useTheme();
  const trpc = useTRPC();
  const netWorth = useQuery(trpc.account.netWorth.queryOptions());
  const accounts = useQuery(trpc.account.list.queryOptions());
  const month = currentMonth();
  // Solde prévisionnel : réel + échéances prévues (non validées) jusqu'à la fin du mois.
  const forecast = useQuery(trpc.account.forecast.queryOptions({ month }));
  const goals = useQuery(trpc.goal.list.queryOptions());

  const sections = useMemo(() => {
    const list = accounts.data ?? [];
    return ACCOUNT_TYPES.map((type) => {
      const data = list.filter((a) => a.type === type);
      return {
        type,
        title: ACCOUNT_TYPE_LABELS[type],
        total: sum(data.map((a) => a.currentBalance)),
        data,
      };
    }).filter((s) => s.data.length > 0);
  }, [accounts.data]);

  const refreshing = accounts.isRefetching || netWorth.isRefetching;
  const refresh = () => {
    void accounts.refetch();
    void netWorth.refetch();
    void forecast.refetch();
    void goals.refetch();
  };

  const forecastTotal = forecast.data?.total;

  const header = (
    <View style={[styles.hero, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View
        accessible
        accessibilityLabel={
          netWorth.data
            ? `Patrimoine total : ${formatMoney(netWorth.data.total)}`
            : "Patrimoine total en cours de chargement"
        }
        testID="patrimoine"
      >
        <Text style={[styles.heroLabel, { color: c.textMuted }]}>Patrimoine total</Text>
        <Text
          style={[
            styles.heroAmount,
            { color: netWorth.data && netWorth.data.total < 0n ? c.expense : c.text },
          ]}
          adjustsFontSizeToFit
          numberOfLines={1}
        >
          {netWorth.data ? formatMoney(netWorth.data.total) : "…"}
        </Text>
      </View>
      {forecastTotal ? (
        <View
          style={[styles.forecast, { borderColor: c.border }]}
          accessible
          accessibilityLabel={`Solde prévu à la fin de ${formatMonth(month)} : ${formatMoney(
            forecastTotal.forecastBalance,
          )}${
            forecastTotal.plannedTotal === 0n
              ? ", aucune échéance prévue d'ici là"
              : `, en tenant compte de ${formatMoney(forecastTotal.plannedTotal, {
                  signDisplay: "exceptZero",
                })} d'échéances prévues non validées`
          }`}
          testID="prevu-fin-de-mois"
        >
          <Text style={[styles.forecastText, { color: c.textMuted }]}>
            Prévu fin de mois :{" "}
            <Text
              style={[
                styles.forecastAmount,
                { color: forecastTotal.forecastBalance < 0n ? c.expense : c.text },
              ]}
            >
              {formatMoney(forecastTotal.forecastBalance)}
            </Text>
          </Text>
        </View>
      ) : null}
    </View>
  );

  let body: ReactElement | null = null;
  if (accounts.isPending) body = <LoadingState label="Chargement des comptes…" />;
  else if (accounts.isError) body = <ErrorState error={accounts.error} onRetry={refresh} />;
  else if (sections.length === 0)
    body = (
      <EmptyState
        title="Aucun compte pour l'instant"
        message="Ajoute tes comptes depuis l'application Web : ils apparaîtront ici."
      />
    );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScreenHeader title="Soldes" />
      <SectionList
        testID="liste-comptes"
        sections={body ? [] : sections}
        keyExtractor={(a) => a.id}
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        ListHeaderComponent={
          <>
            {header}
            {body}
          </>
        }
        // Sous les comptes ; masqué tant que les comptes chargent ou en erreur (un seul état à l'écran).
        ListFooterComponent={
          accounts.isPending || accounts.isError ? undefined : <GoalsSection query={goals} />
        }
        renderSectionHeader={({ section }) => {
          // Un seul compte dans le groupe : son total répèterait simplement son solde.
          const showTotal = section.data.length > 1;
          return (
            <View
              style={styles.sectionHeader}
              accessible
              accessibilityRole="header"
              accessibilityLabel={
                showTotal ? `${section.title}, total ${formatMoney(section.total)}` : section.title
              }
            >
              <Text style={[styles.sectionTitle, { color: c.textMuted }]}>{section.title}</Text>
              {showTotal ? (
                <Text style={[styles.sectionTotal, { color: c.textMuted }]}>
                  {formatMoney(section.total)}
                </Text>
              ) : null}
            </View>
          );
        }}
        renderItem={({ item }) => <AccountRow account={item} />}
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

function AccountRow({ account }: { account: Account }) {
  const c = useTheme();
  const negative = account.currentBalance < 0n;
  const label = `${account.name} : ${formatMoney(account.currentBalance)}${
    account.includeInNetWorth ? "" : ", hors patrimoine"
  }`;
  return (
    <View
      style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
      accessible
      accessibilityLabel={label}
      testID={`compte-${account.name}`}
    >
      <View style={[styles.dot, { backgroundColor: account.color ?? c.primary }]} />
      <View style={styles.nameBox}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
          {account.name}
        </Text>
        {account.includeInNetWorth ? null : (
          <Text style={[styles.note, { color: c.textMuted }]}>Hors patrimoine</Text>
        )}
      </View>
      <Text style={[styles.amount, { color: negative ? c.expense : c.text }]}>
        {formatMoney(account.currentBalance)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: spacing[5], paddingBottom: spacing[8], gap: spacing[2] },
  hero: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing[5],
    marginTop: spacing[2],
    marginBottom: spacing[2],
  },
  heroLabel: { fontSize: fontSize.sm },
  heroAmount: {
    fontSize: fontSize["3xl"],
    fontWeight: "700",
    marginTop: spacing[1],
    fontVariant: ["tabular-nums"],
  },
  forecast: { marginTop: spacing[3], paddingTop: spacing[3], borderTopWidth: 1 },
  forecastText: { fontSize: fontSize.sm },
  forecastAmount: { fontWeight: "600", fontVariant: ["tabular-nums"] },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing[4],
    marginBottom: spacing[1],
  },
  sectionTitle: { fontSize: fontSize.sm, fontWeight: "600", textTransform: "uppercase" },
  sectionTotal: { fontSize: fontSize.sm, fontWeight: "600", fontVariant: ["tabular-nums"] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    padding: spacing[4],
    borderRadius: radius.lg,
    borderWidth: 1,
    minHeight: 56,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  nameBox: { flex: 1 },
  name: { fontSize: fontSize.base, fontWeight: "500" },
  note: { fontSize: fontSize.xs },
  amount: { fontSize: fontSize.base, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
