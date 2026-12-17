import { useTRPC } from "@krab/api-client";
import { formatMoney, monthKeyOf } from "@krab/domain";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type KeypadKey, checkAmount, displayAmountInput, pressKey } from "@/amount";
import { categoryPath, categoryTree, rankRecentCategories } from "@/categories";
import { Button } from "@/components/Button";
import { CategoryGrid } from "@/components/CategoryGrid";
import { Chip } from "@/components/Chip";
import { NumericKeypad } from "@/components/NumericKeypad";
import { ErrorState, LoadingState } from "@/components/StateViews";
import { addDays, formatShortDate, isValidIsoDate, todayIso } from "@/dates";
import { errorMessage } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { STORAGE_KEYS, getItem, setItem } from "@/storage";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { Account, Category } from "@/types";

type Kind = "expense" | "income";

interface Saved {
  type: Kind;
  amount: bigint;
  label: string;
  categoryId: string | null;
  month: string;
}

const haptic = (type: Haptics.NotificationFeedbackType) => {
  if (Platform.OS !== "web") void Haptics.notificationAsync(type);
};

/** Compte par défaut : dernier utilisé, sinon compte par défaut, sinon premier compte courant. */
function defaultAccount(accounts: readonly Account[], lastId: string | null) {
  return (
    accounts.find((a) => a.id === lastId) ??
    accounts.find((a) => a.isDefault) ??
    accounts.find((a) => a.type === "checking") ??
    accounts[0] ??
    null
  );
}

/**
 * US-8.2 : ajout rapide en 3 gestes.
 * 1. montant au pavé numérique ; 2. catégorie ; 3. « Enregistrer ».
 * Compte, date, libellé et type (revenu) restent modifiables via « Options ».
 */
export default function QuickAdd() {
  const c = useTheme();
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();

  const accounts = useQuery(trpc.account.list.queryOptions());
  const categories = useQuery(trpc.category.list.queryOptions());
  const recentTx = useQuery(
    trpc.transaction.list.queryOptions({ limit: 100, types: ["expense", "income", "refund"] }),
  );

  const [amount, setAmount] = useState("");
  const [type, setType] = useState<Kind>("expense");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [lastAccountId, setLastAccountId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso);
  const [customDate, setCustomDate] = useState("");
  const [label, setLabel] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);

  useEffect(() => {
    void getItem(STORAGE_KEYS.lastAccountId)
      .then(setLastAccountId)
      .catch(() => undefined);
  }, []);

  // La confirmation disparaît d'elle-même après quelques secondes.
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 6_000);
    return () => clearTimeout(t);
  }, [saved]);

  const accountList = useMemo(() => accounts.data ?? [], [accounts.data]);
  const categoryList = useMemo(() => categories.data ?? [], [categories.data]);
  const account =
    accountList.find((a) => a.id === accountId) ?? defaultAccount(accountList, lastAccountId);
  const category = categoryList.find((x) => x.id === categoryId) ?? null;

  const tree = useMemo(() => categoryTree(categoryList, type), [categoryList, type]);
  const recent = useMemo(
    () => rankRecentCategories(categoryList, recentTx.data?.items ?? [], type),
    [categoryList, recentTx.data, type],
  );

  // Reste du budget de la catégorie après l'enregistrement (parcours P1).
  const savedBudget = useQuery({
    ...trpc.budget.get.queryOptions({ month: saved?.month ?? "2000-01" }),
    enabled: !!saved && saved.type === "expense" && !!saved.categoryId,
  });
  const savedLine = useMemo(() => {
    if (!saved?.categoryId || !savedBudget.data) return null;
    const cat = categoryList.find((x) => x.id === saved.categoryId);
    const lines = savedBudget.data.lines;
    return (
      lines.find((l) => l.categoryId === saved.categoryId) ??
      (cat?.parentId ? lines.find((l) => l.categoryId === cat.parentId) : undefined) ??
      null
    );
  }, [saved, savedBudget.data, categoryList]);

  const create = useMutation(trpc.transaction.create.mutationOptions());

  function onKey(key: KeypadKey) {
    setError(null);
    setSaved(null);
    setAmount((current) => pressKey(current, key));
  }

  function selectType(next: Kind) {
    if (next === type) return;
    setType(next);
    setCategoryId(null);
  }

  function selectCategory(cat: Category) {
    setError(null);
    setCategoryId(cat.id);
  }

  function reset() {
    setAmount("");
    setCategoryId(null);
    setLabel("");
    setType("expense");
    setDate(todayIso());
    setCustomDate("");
    setOptionsOpen(false);
  }

  function fail(message: string) {
    setError(message);
    haptic(Haptics.NotificationFeedbackType.Error);
    AccessibilityInfo.announceForAccessibility(message);
  }

  function save() {
    const checked = checkAmount(amount);
    if (!checked.ok) return fail(checked.message);
    if (!account) return fail("Aucun compte disponible : ajoute un compte depuis le Web.");
    if (!category && tree.length > 0) return fail("Choisis une catégorie.");
    if (!isValidIsoDate(date)) return fail("Date invalide (AAAA-MM-JJ).");
    const finalLabel =
      label.trim() || category?.name || (type === "expense" ? "Dépense" : "Revenu");
    if (finalLabel.length > 140) return fail("Le libellé est trop long (140 caractères au plus).");

    const usedAccountId = account.id;
    create.mutate(
      {
        type,
        accountId: usedAccountId,
        amount: checked.cents,
        date,
        label: finalLabel,
        categoryId: category?.id ?? null,
      },
      {
        onSuccess: () => {
          haptic(Haptics.NotificationFeedbackType.Success);
          const message = `${type === "expense" ? "Dépense" : "Revenu"} de ${formatMoney(checked.cents)} enregistré${type === "expense" ? "e" : ""}`;
          AccessibilityInfo.announceForAccessibility(message);
          setSaved({
            type,
            amount: checked.cents,
            label: finalLabel,
            categoryId: category?.id ?? null,
            month: monthKeyOf(date),
          });
          setLastAccountId(usedAccountId);
          void setItem(STORAGE_KEYS.lastAccountId, usedAccountId).catch(() => undefined);
          reset();
          void invalidate();
        },
        onError: (e) => fail(errorMessage(e, "L'enregistrement a échoué. Réessaie.")),
      },
    );
  }

  const refreshing = accounts.isRefetching || categories.isRefetching || recentTx.isRefetching;
  const refresh = () => {
    void accounts.refetch();
    void categories.refetch();
    void recentTx.refetch();
  };

  if (accounts.isPending || categories.isPending) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
        <LoadingState />
      </SafeAreaView>
    );
  }
  if (accounts.isError || categories.isError) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
        <ErrorState error={accounts.error ?? categories.error} onRetry={refresh} />
      </SafeAreaView>
    );
  }

  const amountColor = type === "expense" ? c.expense : c.income;
  const today = todayIso();
  const quickDates = [today, addDays(today, -1), addDays(today, -2)];
  const summary = [
    account?.name ?? "Aucun compte",
    formatShortDate(date, today),
    type === "expense" ? "Dépense" : "Revenu",
  ].join(" · ");

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {saved ? (
          <View
            style={[styles.confirm, { borderColor: c.income, backgroundColor: c.surface }]}
            accessibilityLiveRegion="polite"
            testID="confirmation"
          >
            <Text style={[styles.confirmTitle, { color: c.income }]}>
              ✓ {saved.type === "expense" ? "Dépense" : "Revenu"} de {formatMoney(saved.amount)}{" "}
              enregistré{saved.type === "expense" ? "e" : ""}
            </Text>
            <Text style={[styles.confirmText, { color: c.textMuted }]} numberOfLines={1}>
              {saved.label}
            </Text>
            {savedLine ? (
              <Text
                style={[
                  styles.confirmText,
                  { color: savedLine.remaining < 0n ? c.danger : c.text },
                ]}
                testID="confirmation-reste"
              >
                {savedLine.remaining < 0n
                  ? `${savedLine.name} : dépassé de ${formatMoney(-savedLine.remaining)}`
                  : `${savedLine.name} : reste ${formatMoney(savedLine.remaining)}`}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View
          style={styles.amountBox}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`Montant : ${amount ? displayAmountInput(amount) : "0"} euros`}
          testID="montant"
        >
          <Text style={[styles.amountText, { color: amount ? amountColor : c.textMuted }]}>
            {amount ? (type === "expense" ? "−" : "+") : ""}
            {displayAmountInput(amount)} €
          </Text>
        </View>

        {error ? (
          <Text
            style={[styles.error, { color: c.danger }]}
            accessibilityRole="alert"
            testID="erreur-ajout"
          >
            {error}
          </Text>
        ) : null}

        <Pressable
          onPress={() => setOptionsOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel={`Options : ${summary}`}
          accessibilityHint="Modifier le compte, la date, le libellé ou le type"
          accessibilityState={{ expanded: optionsOpen }}
          testID="options"
          style={[styles.optionsRow, { borderColor: c.border, backgroundColor: c.surface }]}
        >
          <Text style={[styles.optionsText, { color: c.text }]} numberOfLines={1}>
            {summary}
          </Text>
          <Text style={{ color: c.textMuted }}>{optionsOpen ? "▴" : "▾"}</Text>
        </Pressable>

        {optionsOpen ? (
          <View
            style={[styles.options, { borderColor: c.border, backgroundColor: c.surface }]}
            testID="options-detail"
          >
            <Text style={[styles.optionLabel, { color: c.textMuted }]}>Type</Text>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Type">
              <Chip
                label="Dépense"
                selected={type === "expense"}
                onPress={() => selectType("expense")}
                testID="type-depense"
              />
              <Chip
                label="Revenu"
                selected={type === "income"}
                onPress={() => selectType("income")}
                testID="type-revenu"
              />
            </View>

            <Text style={[styles.optionLabel, { color: c.textMuted }]}>Compte</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
              accessibilityRole="radiogroup"
              accessibilityLabel="Compte"
            >
              {accountList.map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  selected={account?.id === a.id}
                  onPress={() => setAccountId(a.id)}
                  testID={`choix-compte-${a.name}`}
                />
              ))}
            </ScrollView>

            <Text style={[styles.optionLabel, { color: c.textMuted }]}>Date</Text>
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Date">
              {quickDates.map((d, i) => (
                <Chip
                  key={d}
                  label={i === 2 ? "Avant-hier" : formatShortDate(d, today)}
                  selected={date === d && !customDate}
                  onPress={() => {
                    setCustomDate("");
                    setDate(d);
                  }}
                  testID={`date-${i}`}
                />
              ))}
            </View>
            <TextInput
              value={customDate}
              onChangeText={(text) => {
                setCustomDate(text);
                setDate(text.trim() || today);
              }}
              placeholder="Autre date : AAAA-MM-JJ"
              placeholderTextColor={c.textMuted}
              accessibilityLabel="Autre date, au format année-mois-jour"
              autoCorrect={false}
              maxLength={10}
              testID="date-autre"
              style={[styles.input, { borderColor: c.border, color: c.text }]}
            />

            <Text style={[styles.optionLabel, { color: c.textMuted }]}>Libellé</Text>
            <TextInput
              value={label}
              onChangeText={setLabel}
              placeholder={category ? category.name : "Libellé (facultatif)"}
              placeholderTextColor={c.textMuted}
              accessibilityLabel="Libellé, facultatif. Par défaut : le nom de la catégorie"
              maxLength={140}
              testID="libelle"
              style={[styles.input, { borderColor: c.border, color: c.text }]}
            />
          </View>
        ) : null}

        {tree.length ? (
          <CategoryGrid
            recent={recent}
            tree={tree}
            all={categoryList}
            selectedId={categoryId}
            onSelect={selectCategory}
          />
        ) : (
          <Text style={{ color: c.textMuted }}>
            Aucune catégorie de {type === "expense" ? "dépense" : "revenu"} : crée-les depuis le
            Web.
          </Text>
        )}
      </ScrollView>

      <View style={[styles.bottom, { borderColor: c.border, backgroundColor: c.background }]}>
        <NumericKeypad onKey={onKey} onClear={() => setAmount("")} />
        <Button
          label={category ? `Enregistrer · ${categoryPath(category, categoryList)}` : "Enregistrer"}
          accessibilityLabel={`Enregistrer ${type === "expense" ? "la dépense" : "le revenu"}`}
          onPress={save}
          loading={create.isPending}
          testID="enregistrer"
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing[4], gap: spacing[3] },
  confirm: { borderWidth: 1, borderRadius: radius.lg, padding: spacing[3], gap: 2 },
  confirmTitle: { fontSize: fontSize.base, fontWeight: "700" },
  confirmText: { fontSize: fontSize.sm },
  amountBox: { alignItems: "center", paddingVertical: spacing[1] },
  amountText: { fontSize: 40, fontWeight: "700", fontVariant: ["tabular-nums"] },
  error: { textAlign: "center", fontSize: fontSize.sm, fontWeight: "600" },
  optionsRow: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  optionsText: { flex: 1, fontSize: fontSize.sm },
  options: { borderWidth: 1, borderRadius: radius.md, padding: spacing[3], gap: spacing[2] },
  optionLabel: { fontSize: fontSize.xs, fontWeight: "600", textTransform: "uppercase" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chipsRow: { flexDirection: "row", gap: spacing[2] },
  input: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing[3],
    fontSize: fontSize.base,
  },
  bottom: {
    paddingHorizontal: spacing[4],
    paddingTop: spacing[2],
    paddingBottom: spacing[3],
    gap: spacing[2],
    borderTopWidth: 1,
  },
});
