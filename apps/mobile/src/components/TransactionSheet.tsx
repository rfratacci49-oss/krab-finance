import { useTRPC } from "@krab/api-client";
import { abs, formatMoney } from "@krab/domain";
import { transactionUpdateInput } from "@krab/validation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { centsToInput, checkAmount } from "@/amount";
import { categoryPath, categoryTree } from "@/categories";
import { addDays, formatDate, isValidIsoDate, todayIso } from "@/dates";
import { errorMessage, isConflict } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { Account, Category, TransactionItem } from "@/types";
import { Button } from "./Button";
import { CategoryGrid } from "./CategoryGrid";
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
  tx: initialTx,
  accounts,
  categories,
  deleting,
  onClose,
  onSaved,
  onDelete,
}: Props) {
  const c = useTheme();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateFinance();
  // Version affichée : remplacée par la version du serveur après « Recharger » (conflit).
  const [tx, setTx] = useState(initialTx);
  const [confirming, setConfirming] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const editable = isSimplyEditable(tx);

  /** Relit la transaction sur le serveur et remplace le formulaire (modifications locales perdues). */
  const reload = useCallback(async () => {
    const fresh = await queryClient.fetchQuery({
      ...trpc.transaction.get.queryOptions({ id: tx.id }),
      staleTime: 0,
    });
    setTx(fresh);
    setDirty(false);
    void invalidate();
  }, [queryClient, trpc, tx.id, invalidate]);

  // « Annuler » : confirmation seulement s'il y a des modifications non enregistrées.
  function requestClose() {
    if (dirty) setConfirmingDiscard(true);
    else onClose();
  }

  const deleteSection = (
    <>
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
    </>
  );

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={requestClose}
      testID="fiche-transaction"
    >
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
        <View style={[styles.header, { borderColor: c.border }]}>
          <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
            {editable ? "Modifier la transaction" : TYPE_LABELS[tx.type]}
          </Text>
          <Button
            label={editable ? "Annuler" : "Fermer"}
            variant="ghost"
            onPress={requestClose}
            accessibilityHint={dirty ? "Demande une confirmation" : undefined}
            testID="fermer-fiche"
          />
        </View>
        {confirmingDiscard ? (
          <View
            style={[styles.discard, { borderColor: c.warning, backgroundColor: c.surface }]}
            accessibilityRole="alert"
            testID="confirmation-abandon"
          >
            <Text style={[styles.confirmTitle, { color: c.text }]}>
              Abandonner les modifications ?
            </Text>
            <View style={styles.confirmButtons}>
              <Button
                label="Continuer"
                variant="secondary"
                onPress={() => setConfirmingDiscard(false)}
                style={styles.flex}
                testID="continuer-modification"
              />
              <Button
                label="Abandonner"
                variant="danger"
                onPress={onClose}
                style={styles.flex}
                testID="abandonner-modification"
              />
            </View>
          </View>
        ) : null}
        {editable ? (
          <EditForm
            // Nouvelle version du serveur : formulaire réinitialisé avec ses valeurs.
            key={`${tx.id}-${tx.updatedAt.getTime()}`}
            tx={tx}
            categories={categories}
            onSaved={onSaved}
            onReload={reload}
            onDirtyChange={setDirty}
            footer={deleteSection}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <ReadOnly tx={tx} accounts={accounts} categories={categories} />
            {deleteSection}
          </ScrollView>
        )}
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
          label={tx.transferDirection === "in" ? "Depuis" : "Vers"}
          value={tx.counterpartAccountName ?? accountName(tx.counterpartAccountId)}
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
  onReload,
  onDirtyChange,
  footer,
}: {
  tx: TransactionItem & { type: EditableType };
  categories: readonly Category[];
  onSaved: () => void;
  /** Relit la transaction sur le serveur (après un conflit de modification). */
  onReload: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  /** Contenu affiché en fin de défilement (suppression). */
  footer: ReactNode;
}) {
  const c = useTheme();
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const split = tx.splits[0];
  const initialAmount = centsToInput(tx.amount);
  const initialCategoryId = split?.categoryId ?? null;
  const [amount, setAmount] = useState(initialAmount);
  const [label, setLabel] = useState(tx.label);
  const [date, setDate] = useState(tx.date);
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);

  const kind = tx.type === "income" ? "income" : "expense";
  const tree = useMemo(() => categoryTree(categories, kind), [categories, kind]);
  const update = useMutation(trpc.transaction.update.mutationOptions());

  const dirty =
    amount !== initialAmount ||
    label !== tx.label ||
    date !== tx.date ||
    categoryId !== initialCategoryId;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const today = todayIso();
  const quickDates = [
    { iso: today, label: "Aujourd'hui" },
    { iso: addDays(today, -1), label: "Hier" },
    { iso: addDays(today, -2), label: "Avant-hier" },
  ];
  const dateValid = isValidIsoDate(date);

  async function reload() {
    setReloading(true);
    try {
      await onReload();
    } catch (e) {
      setError(errorMessage(e, "Impossible de recharger la transaction. Réessaie."));
    } finally {
      setReloading(false);
    }
  }

  function save() {
    setError(null);
    setConflict(false);
    const checked = checkAmount(amount);
    if (!checked.ok) return setError(checked.message);
    if (!dateValid) return setError("Date invalide (AAAA-MM-JJ).");
    // Les champs non modifiables sur mobile sont repris tels quels.
    const parsed = transactionUpdateInput.safeParse({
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
      // Version lue : l'API refuse (CONFLICT) si la transaction a changé ailleurs entre-temps.
      expectedUpdatedAt: tx.updatedAt,
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Saisie invalide.");
    // Données validées (et normalisées) par le schéma partagé : c'est elles qu'on envoie.
    update.mutate(parsed.data, {
      onSuccess: async () => {
        await invalidate();
        onSaved();
      },
      onError: (e) => {
        if (isConflict(e)) setConflict(true);
        else setError(errorMessage(e));
      },
    });
  }

  const input = [
    styles.input,
    { borderColor: c.border, color: c.text, backgroundColor: c.surface },
  ];
  return (
    <>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.form} testID="formulaire-transaction">
          <Text style={[styles.fieldLabel, { color: c.textMuted }]}>
            {TYPE_LABELS[tx.type]} · montant
          </Text>
          <View style={[styles.suffixed, { borderColor: c.border, backgroundColor: c.surface }]}>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              accessibilityLabel="Montant en euros"
              testID="champ-montant"
              style={[styles.suffixedInput, { color: c.text }]}
            />
            <Text style={[styles.suffix, { color: c.textMuted }]} accessibilityElementsHidden>
              €
            </Text>
          </View>

          <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Libellé</Text>
          <TextInput
            value={label}
            onChangeText={setLabel}
            maxLength={140}
            accessibilityLabel="Libellé"
            testID="champ-libelle"
            style={input}
          />

          <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Date</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Date">
            {quickDates.map((d, i) => (
              <Chip
                key={d.iso}
                label={d.label}
                selected={date === d.iso}
                onPress={() => setDate(d.iso)}
                testID={`fiche-date-${i}`}
              />
            ))}
          </View>
          <TextInput
            value={date}
            onChangeText={setDate}
            maxLength={10}
            autoCorrect={false}
            placeholder="AAAA-MM-JJ"
            placeholderTextColor={c.textMuted}
            accessibilityLabel="Date, au format année-mois-jour"
            testID="champ-date"
            style={input}
          />
          <Text
            style={[styles.dateHint, { color: dateValid ? c.textMuted : c.danger }]}
            testID="date-en-clair"
          >
            {dateValid ? formatDate(date) : "Date invalide : format AAAA-MM-JJ"}
          </Text>

          <Text style={[styles.fieldLabel, { color: c.textMuted }]}>Catégorie</Text>
          <View style={styles.chips}>
            <Chip
              label="Sans catégorie"
              selected={categoryId === null}
              onPress={() => setCategoryId(null)}
              testID="fiche-categorie-aucune"
            />
          </View>
          <CategoryGrid
            recent={[]}
            tree={tree}
            all={categories}
            selectedId={categoryId}
            onSelect={(cat) => setCategoryId(cat.id)}
            idPrefix="fiche-"
          />
        </View>
        {footer}
      </ScrollView>
      <View style={[styles.bottom, { borderColor: c.border, backgroundColor: c.background }]}>
        {conflict ? (
          <View
            style={[styles.conflict, { borderColor: c.warning, backgroundColor: c.surface }]}
            accessibilityRole="alert"
            testID="conflit-modification"
          >
            <Text style={[styles.confirmTitle, { color: c.text }]}>
              Transaction modifiée ailleurs
            </Text>
            <Text style={{ color: c.textMuted }}>
              Elle a changé depuis son ouverture (sur le Web ou un autre appareil). Recharge-la pour
              voir la dernière version : tes modifications ici seront perdues.
            </Text>
            <Button
              label="Recharger"
              variant="secondary"
              loading={reloading}
              onPress={() => void reload()}
              accessibilityHint="Remplace le formulaire par la dernière version"
              testID="recharger-transaction"
            />
          </View>
        ) : null}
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
    </>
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
  suffixed: {
    minHeight: minTouchTarget + 4,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing[3],
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  suffixedInput: {
    flex: 1,
    minHeight: minTouchTarget + 2,
    fontSize: fontSize.base,
    fontVariant: ["tabular-nums"],
  },
  suffix: { fontSize: fontSize.base, fontWeight: "600" },
  dateHint: { fontSize: fontSize.sm },
  discard: {
    margin: spacing[3],
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing[3],
    gap: spacing[2],
  },
  bottom: {
    paddingHorizontal: spacing[5],
    paddingTop: spacing[2],
    paddingBottom: spacing[3],
    gap: spacing[2],
    borderTopWidth: 1,
  },
  error: { fontSize: fontSize.sm, fontWeight: "600" },
  conflict: { borderWidth: 1, borderRadius: radius.md, padding: spacing[3], gap: spacing[2] },
  confirm: { borderWidth: 1, borderRadius: radius.md, padding: spacing[4], gap: spacing[3] },
  confirmTitle: { fontSize: fontSize.base, fontWeight: "700" },
  confirmButtons: { flexDirection: "row", gap: spacing[2] },
});
