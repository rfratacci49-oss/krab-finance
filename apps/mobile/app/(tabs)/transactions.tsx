import { useTRPC, useTRPCClient } from "@krab/api-client";
import { formatMoney } from "@krab/domain";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import { type ReactElement, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { categoryPath } from "@/categories";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Snackbar, useSnackbar } from "@/components/Snackbar";
import { EmptyState, ErrorState, LoadingState } from "@/components/StateViews";
import { TYPE_LABELS, TransactionSheet } from "@/components/TransactionSheet";
import { formatDayHeader, todayIso } from "@/dates";
import { errorMessage } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { type Palette, fontSize, radius, spacing, useTheme } from "@/theme";
import type { Account, Category, TransactionItem } from "@/types";

const PAGE_SIZE = 30;

/** US-8.5 : dernières transactions groupées par jour, pagination infinie. */
export default function Transactions() {
  const c = useTheme();
  const trpc = useTRPC();
  const client = useTRPCClient();
  const invalidate = useInvalidateFinance();
  const snackbar = useSnackbar();
  const [selected, setSelected] = useState<TransactionItem | null>(null);

  const accounts = useQuery(trpc.account.list.queryOptions({ includeArchived: true }));
  const categories = useQuery(trpc.category.list.queryOptions());

  // Clé préfixée par transaction.list : invalidée avec le reste des transactions après chaque écriture.
  const list = useInfiniteQuery({
    queryKey: [...trpc.transaction.list.queryKey({ limit: PAGE_SIZE }), "infinite"],
    queryFn: ({ pageParam }) =>
      client.transaction.list.query({ limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE_SIZE : undefined),
  });

  const sections = useMemo(() => {
    const items = list.data?.pages.flatMap((p) => p.items) ?? [];
    const seen = new Set<string>();
    const out: { date: string; data: TransactionItem[] }[] = [];
    for (const tx of items) {
      if (seen.has(tx.id)) continue; // décalage possible entre pages après un ajout
      seen.add(tx.id);
      const last = out.at(-1);
      if (last && last.date === tx.date) last.data.push(tx);
      else out.push({ date: tx.date, data: [tx] });
    }
    return out;
  }, [list.data]);

  const restore = useMutation(
    trpc.transaction.restore.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        snackbar.show({ message: "Transaction restaurée", tone: "success" });
      },
      onError: (e) => snackbar.show({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const remove = useMutation(trpc.transaction.delete.mutationOptions());

  function deleteTx(tx: TransactionItem) {
    remove.mutate(
      { id: tx.id },
      {
        onSuccess: async () => {
          setSelected(null);
          snackbar.show({
            message:
              tx.type === "transfer"
                ? "Transfert supprimé"
                : `Transaction « ${tx.label} » supprimée`,
            action: { label: "Annuler", onPress: () => restore.mutate({ id: tx.id }) },
          });
          await invalidate();
        },
        onError: (e) => snackbar.show({ message: errorMessage(e), tone: "error" }),
      },
    );
  }

  const refreshing = list.isRefetching && !list.isFetchingNextPage;
  const refresh = () => {
    void list.refetch();
    void accounts.refetch();
    void categories.refetch();
  };

  let body: ReactElement | null = null;
  if (list.isPending) body = <LoadingState label="Chargement des transactions…" />;
  else if (list.isError) body = <ErrorState error={list.error} onRetry={refresh} />;
  else if (sections.length === 0)
    body = (
      <EmptyState
        title="Aucune transaction"
        message="Ajoute ta première dépense avec l'onglet « Ajouter »."
      />
    );

  const today = todayIso();
  const accountList = accounts.data ?? [];
  const categoryList = categories.data ?? [];
  // Le compte n'est utile dans le sous-titre que si l'utilisateur en a plusieurs actifs.
  const showAccount = accountList.filter((a) => !a.archivedAt).length > 1;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScreenHeader title="Transactions" />
      <SectionList
        testID="liste-transactions"
        sections={body ? [] : sections}
        keyExtractor={(tx) => tx.id}
        stickySectionHeadersEnabled
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListHeaderComponent={body ?? undefined}
        renderSectionHeader={({ section }) => (
          <Text
            style={[styles.day, { color: c.textMuted, backgroundColor: c.background }]}
            accessibilityRole="header"
          >
            {formatDayHeader(section.date, today)}
          </Text>
        )}
        renderItem={({ item }) => (
          <TransactionRow
            tx={item}
            accounts={accountList}
            categories={categoryList}
            showAccount={showAccount}
            onPress={() => setSelected(item)}
          />
        )}
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <ActivityIndicator style={styles.footer} color={c.primary} />
          ) : !body && !list.hasNextPage && sections.length > 0 ? (
            <Text style={[styles.footer, styles.end, { color: c.textMuted }]}>
              Tu as tout vu. L&apos;historique complet est sur le Web.
            </Text>
          ) : undefined
        }
        contentContainerStyle={styles.content}
      />
      {selected ? (
        <TransactionSheet
          tx={selected}
          accounts={accountList}
          categories={categoryList}
          deleting={remove.isPending}
          onClose={() => setSelected(null)}
          onSaved={() => {
            setSelected(null);
            snackbar.show({ message: "Modifications enregistrées", tone: "success" });
          }}
          onDelete={deleteTx}
        />
      ) : null}
      <Snackbar current={snackbar.current} onHide={snackbar.hide} />
    </SafeAreaView>
  );
}

function amountColor(tx: TransactionItem, c: Palette) {
  if (tx.type === "transfer") return c.transfer;
  if (tx.type === "adjustment") return c.textMuted;
  return tx.amount < 0n ? c.expense : c.income;
}

function subtitle(
  tx: TransactionItem,
  accounts: readonly Account[],
  categories: readonly Category[],
  showAccount: boolean,
) {
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name;
  if (tx.type === "transfer") {
    // Une seule entrée par transfert (jambe sortante sans filtre de compte) : sens et compte
    // opposé viennent de l'API.
    const other = tx.counterpartAccountName ?? accountName(tx.counterpartAccountId);
    if (!other) return TYPE_LABELS.transfer;
    return `Transfert ${tx.transferDirection === "in" ? "depuis" : "vers"} ${other}`;
  }
  if (tx.type === "adjustment") return TYPE_LABELS.adjustment;
  if (tx.splits.length > 1) return `Ventilée sur ${tx.splits.length} catégories`;
  const cat = categories.find((x) => x.id === tx.splits[0]?.categoryId);
  const parts = [cat ? categoryPath(cat, categories) : "Sans catégorie"];
  if (tx.type === "refund") parts.push("remboursement");
  const account = showAccount ? accountName(tx.accountId) : undefined;
  if (account) parts.push(account);
  return parts.join(" · ");
}

function TransactionRow({
  tx,
  accounts,
  categories,
  showAccount,
  onPress,
}: {
  tx: TransactionItem;
  accounts: readonly Account[];
  categories: readonly Category[];
  showAccount: boolean;
  onPress: () => void;
}) {
  const c = useTheme();
  const amount = formatMoney(tx.amount, { signDisplay: "exceptZero" });
  const sub = subtitle(tx, accounts, categories, showAccount);
  // Échéance prévue (récurrence ou saisie « prévue ») : hors solde réel tant qu'elle n'est pas validée.
  const planned = tx.status === "planned";
  const status = planned
    ? "prévue, pas encore débitée"
    : tx.status === "pending"
      ? "en attente"
      : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[tx.label, amount, status, sub].filter(Boolean).join(", ")}
      accessibilityHint="Ouvre la fiche de la transaction"
      testID={`transaction-${tx.id}`}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: c.surface, borderColor: c.border, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={styles.rowText}>
        <View style={styles.labelLine}>
          <Text style={[styles.label, styles.flexShrink, { color: c.text }]} numberOfLines={1}>
            {tx.label}
          </Text>
          {planned ? (
            <Text
              style={[styles.badge, { color: c.primary, borderColor: c.primary }]}
              testID="badge-prevue"
            >
              Prévue
            </Text>
          ) : null}
        </View>
        <Text style={[styles.sub, { color: c.textMuted }]} numberOfLines={1}>
          {tx.status === "pending" ? "En attente · " : ""}
          {sub}
        </Text>
      </View>
      <Text
        style={[
          styles.amount,
          planned && styles.plannedAmount,
          { color: planned ? c.textMuted : amountColor(tx, c) },
        ]}
      >
        {amount}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: spacing[5], paddingBottom: spacing[10] },
  day: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    paddingTop: spacing[4],
    paddingBottom: spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderRadius: radius.lg,
    borderWidth: 1,
    minHeight: 60,
    marginBottom: spacing[2],
  },
  rowText: { flex: 1, gap: 2 },
  labelLine: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  flexShrink: { flexShrink: 1 },
  badge: {
    fontSize: fontSize.xs,
    fontWeight: "600",
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing[1] + 2,
    paddingVertical: 1,
  },
  plannedAmount: { fontStyle: "italic" },
  label: { fontSize: fontSize.base, fontWeight: "500" },
  sub: { fontSize: fontSize.xs },
  amount: { fontSize: fontSize.base, fontWeight: "600", fontVariant: ["tabular-nums"] },
  footer: { paddingVertical: spacing[6] },
  end: { textAlign: "center", fontSize: fontSize.sm },
});
