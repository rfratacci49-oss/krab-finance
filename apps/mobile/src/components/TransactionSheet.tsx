import { useTRPC } from "@krab/api-client";
import { abs, formatMoney } from "@krab/domain";
import { transactionUpdateInput } from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { centsToInput, checkAmount } from "@/amount";
import { categoryPath, categoryTree } from "@/categories";
import { formatDate, isValidIsoDate } from "@/dates";
import { errorMessage } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { Account, Category, TransactionItem } from "@/types";
import { Button } from "./Button";
import { Chip } from "./Chip";

export const TYPE_LABELS: Record<TransactionItem["type"], string> = {
  expense: "Dépense",
  income: "Revenu",
  refund: "Remboursement",
  transfer: "Transfert",
  adjustment: "Ajustement de solde",
};

type EditableType = "expense" | "income" | "refund";

/** Modification simple sur mobile : une seule ventilation, ni transfert ni ajustement. */
export function isSimplyEditable(
  tx: TransactionItem,
): tx is TransactionItem & { type: EditableType } {
  return (
    (tx.type === "expense" || tx.type === "income" || tx.type === "refund") && tx.splits.length <= 1
  );
}

interface Props {
  tx: TransactionItem;
  accounts: readonly Account[];
  categories: readonly Category[];
  deleting: boolean;
  onClose: () => void;
  onSaved: () => void;
  onDelete: (tx: TransactionItem) => void;
}

/** Fiche d'une transaction (US-8.5) : modification simple ou lecture seule, suppression confirmée. */
export function TransactionSheet({
  tx,
  accounts,
  categories,
  deleting,
  onClose,
  onSaved,
  onDelete,
}: Props) {
  const c = useTheme();
  const [confirming, setConfirming] = useState(false);
  const editable = isSimplyEditable(tx);

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      testID="fiche-transaction"
    >
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
        <View style={[styles.header, { borderColor: c.border }]}>
          <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
            {editable ? "Modifier la transaction" : TYPE_LABELS[tx.type]}
          </Text>
          <Button label="Fermer" variant="ghost" onPress={onClose} testID="fermer-fiche" />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {editable ? (
            <EditForm tx={tx} categories={categories} onSaved={onSaved} />
          ) : (
            <ReadOnly tx={tx} accounts={accounts} categories={categories} />
          )}

          <View style={[styles.separator, { backgroundColor: c.border }]} />
          {confirming ? (
            <View
              style={[styles.confirm, { borderColor: c.danger, backgroundColor: c.surface }]}
              accessibilityRole="alert"
            >
              <Text style={[styles.confirmTitle, { color: c.text }]}>
                Supprimer {tx.type === "transfer" ? "ce transfert" : "cette transaction"} ?
              </Text>
              <Text style={{ color: c.textMuted }}>
                {tx.type === "transfer"
                  ? "Les deux mouvements du transfert seront supprimés. Tu pourras annuler juste après."
                  : "Soldes et budgets seront recalculés. Tu pourras annuler juste après."}
              </Text>
              <View style={styles.confirmButtons}>
                <Button
                  label="Garder"
                  variant="secondary"
                  onPress={() => setConfirming(false)}
                  style={styles.flex}
                  testID="annuler-suppression"
                />
                <Button
                  label="Supprimer"
                  variant="danger"
                  loading={deleting}
                  onPress={() => onDelete(tx)}
                  style={styles.flex}
                  testID="confirmer-suppression"
                />
              </View>
            </View>
          ) : (
            <Button
              label="Supprimer"
              variant="secondary"
              onPress={() => setConfirming(true)}
              accessibilityHint="Demande une confirmation"
              testID="supprimer"
            />
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function ReadOnly({
  tx,
  accounts,
  categories,
}: {
  tx: TransactionItem;
  accounts: readonly Account[];
  categories: readonly Category[];
}) {
  const c = useTheme();
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? "—";
  const catName = (id: string | null) => {
    const cat = categories.find((x) => x.id === id);
    return cat ? categoryPath(cat, categories) : "Sans catégorie";
  };
  const reason =
    tx.type === "transfer"
      ? "Ce transfert est à modifier sur le Web."
      : tx.type === "adjustment"
        ? "Un ajustement de solde est à modifier sur le Web."
        : "Cette transaction est ventilée sur plusieurs catégories : à modifier sur le Web.";
  return (
    <View style={styles.readOnly} testID="lecture-seule">
      <View style={[styles.notice, { backgroundColor: c.surfaceMuted, borderColor: c.border }]}>
        <Text style={{ color: c.text }}>{reason}</Text>
      </View>
      <Field label="Libellé" value={tx.label} />
      <Field label="Montant" value={formatMoney(tx.amount, { signDisplay: "exceptZero" })} />
      <Field label="Date" value={formatDate(tx.date)} />
      <Field label="Compte" value={accountName(tx.accountId)} />
      {tx.type === "transfer" ? (
        <Field
          label={tx.amount < 0n ? "Vers" : "Depuis"}
          value={accountName(tx.counterpartAccountId)}
        />
      ) : null}
      {tx.splits.length > 1 ? (
        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Ventilation</Text>
          {tx.splits.map((s) => (
            <View key={s.id} style={styles.splitRow}>
              <Text style={[styles.flex, { color: c.text }]}>{catName(s.categoryId)}</Text>
              <Text style={{ color: c.text, fontVariant: ["tabular-nums"] }}>
                {formatMoney(abs(s.amount))}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.field} accessible accessibilityLabel={`${label} : ${value}`}>
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>{label}</Text>
      <Text style={[styles.fieldValue, { color: c.text }]}>{value}</Text>
    </View>
  );
}

function EditForm({
  tx,
  categories,
  onSaved,
}: {
  tx: TransactionItem & { type: EditableType };
  categories: readonly Category[];
  onSaved: () => void;
}) {
  const c = useTheme();
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const split = tx.splits[0];
  const [amount, setAmount] = useState(centsToInput(tx.amount));
  const [label, setLabel] = useState(tx.label);
  const [date, setDate] = useState(tx.date);
  const [categoryId, setCategoryId] = useState<string | null>(split?.categoryId ?? null);
  const [error, setError] = useState<string | null>(null);

  const kind = tx.type === "income" ? "income" : "expense";
  const tree = useMemo(() => categoryTree(categories, kind), [categories, kind]);
  const update = useMutation(trpc.transaction.update.mutationOptions());

  function save() {
    setError(null);
    const checked = checkAmount(amount);
    if (!checked.ok) return setError(checked.message);
    if (!isValidIsoDate(date)) return setError("Date invalide (AAAA-MM-JJ).");
    // Les champs non modifiables sur mobile sont repris tels quels.
    const payload = {
      id: tx.id,
      type: tx.type,
      accountId: tx.accountId,
      amount: checked.cents,
      date,
      label: label.trim(),
      payee: tx.payee,
      categoryId,
      projectId: split?.projectId ?? null,
      projectCategoryId: split?.projectCategoryId ?? null,
      paymentMethodId: tx.paymentMethodId,
      refundOfId: tx.refundOfId,
      status: tx.status,
      isExceptional: tx.isExceptional,
      note: tx.note,
    };
    const parsed = transactionUpdateInput.safeParse(payload);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Saisie invalide.");
    update.mutate(payload, {
      onSuccess: async () => {
        await invalidate();
        onSaved();
      },
      onError: (e) => setError(errorMessage(e)),
    });
  }

  const input = [
    styles.input,
    { borderColor: c.border, color: c.text, backgroundColor: c.surface },
  ];
  return (
    <View style={styles.form} testID="formulaire-transaction">
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>
        {TYPE_LABELS[tx.type]} · montant en euros
      </Text>
      <TextInput
        value={amount}
        onChangeText={setAmount}
        keyboardType="decimal-pad"
        accessibilityLabel="Montant en euros"
        testID="champ-montant"
        style={input}
      />
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Libellé</Text>
      <TextInput
        value={label}
        onChangeText={setLabel}
        maxLength={140}
        accessibilityLabel="Libellé"
        testID="champ-libelle"
        style={input}
      />
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Date (AAAA-MM-JJ)</Text>
      <TextInput
        value={date}
        onChangeText={setDate}
        maxLength={10}
        autoCorrect={false}
        accessibilityLabel="Date, au format année-mois-jour"
        testID="champ-date"
        style={input}
      />
      <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Catégorie</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Catégorie">
        <Chip
          label="Sans catégorie"
          selected={categoryId === null}
          onPress={() => setCategoryId(null)}
          testID="fiche-categorie-aucune"
        />
        {tree.flatMap(({ parent, children }) => [
          <Chip
            key={parent.id}
            label={parent.name}
            selected={categoryId === parent.id}
            onPress={() => setCategoryId(parent.id)}
            testID={`fiche-categorie-${parent.name}`}
          />,
          ...children.map((child) => (
            <Chip
              key={child.id}
              label={`${parent.name} › ${child.name}`}
              selected={categoryId === child.id}
              onPress={() => setCategoryId(child.id)}
              testID={`fiche-categorie-${child.name}`}
            />
          )),
        ])}
      </View>
      {error ? (
        <Text style={[styles.error, { color: c.danger }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button
        label="Enregistrer les modifications"
        onPress={save}
        loading={update.isPending}
        testID="enregistrer-modification"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: spacing[5],
    paddingRight: spacing[2],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
  },
  title: { fontSize: fontSize.lg, fontWeight: "700", flex: 1 },
  content: { padding: spacing[5], gap: spacing[3], paddingBottom: spacing[10] },
  separator: { height: 1, marginVertical: spacing[2] },
  readOnly: { gap: spacing[3] },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: spacing[3] },
  field: { gap: 2 },
  fieldLabel: { fontSize: fontSize.xs, fontWeight: "600", textTransform: "uppercase" },
  fieldValue: { fontSize: fontSize.base },
  splitRow: { flexDirection: "row", gap: spacing[2], paddingVertical: spacing[1] },
  form: { gap: spacing[2] },
  input: {
    minHeight: minTouchTarget + 4,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing[3],
    fontSize: fontSize.base,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  error: { fontSize: fontSize.sm, fontWeight: "600" },
  confirm: { borderWidth: 1, borderRadius: radius.md, padding: spacing[4], gap: spacing[3] },
  confirmTitle: { fontSize: fontSize.base, fontWeight: "700" },
  confirmButtons: { flexDirection: "row", gap: spacing[2] },
});
