import { useTRPC } from "@krab/api-client";
import { formatMoney } from "@krab/domain";
import { useQuery } from "@tanstack/react-query";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "@/theme";

export default function Balances() {
  const c = useTheme();
  const trpc = useTRPC();
  const netWorth = useQuery(trpc.account.netWorth.queryOptions());
  const accounts = useQuery(trpc.account.list.queryOptions());

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <Text style={[styles.label, { color: c.textMuted }]}>Patrimoine total</Text>
      <Text style={[styles.total, { color: c.text }]} accessibilityRole="header">
        {netWorth.data ? formatMoney(netWorth.data.total) : "…"}
      </Text>
      <FlatList
        data={accounts.data ?? []}
        keyExtractor={(a) => a.id}
        refreshControl={
          <RefreshControl
            refreshing={accounts.isRefetching}
            onRefresh={() => {
              void accounts.refetch();
              void netWorth.refetch();
            }}
          />
        }
        ListEmptyComponent={
          accounts.isPending ? undefined : (
            <Text style={{ color: c.textMuted, textAlign: "center", marginTop: 24 }}>
              Ajoute tes comptes depuis l&apos;application Web.
            </Text>
          )
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={[styles.dot, { backgroundColor: item.color ?? c.primary }]} />
            <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={[styles.amount, { color: c.text }]}>
              {formatMoney(item.currentBalance)}
            </Text>
          </View>
        )}
        contentContainerStyle={{ gap: 8, paddingBottom: 24 }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  label: { fontSize: 14 },
  total: {
    fontSize: 36,
    fontWeight: "700",
    marginTop: 4,
    marginBottom: 24,
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 56,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { flex: 1, fontSize: 16, fontWeight: "500" },
  amount: { fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
