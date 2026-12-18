import { useTRPC } from "@krab/api-client";
import { abs, formatMoney } from "@krab/domain";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type KeypadKey, centsToInput, checkAmount, inputToCents, pressKey } from "@/amount";
import { formatDate, todayIso } from "@/dates";
import { errorMessage } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { fontSize, radius, spacing, useTheme } from "@/theme";
import type { Occurrence } from "@/types";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { NumericKeypad } from "./NumericKeypad";

interface Props {
  occurrence: Occurrence;
  onClose: () => void;
  /** Échéance validée (montant signé et date retenus par l'API). */
  onConfirmed: (result: { amount: bigint; date: string }) => void;
}

/** Validation d'une échéance (EPIC 9) : montant ajustable au pavé numérique, date prévue ou du jour. */
export function OccurrenceConfirmSheet({ occurrence, onClose, onConfirmed }: Props) {
  const c = useTheme();
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const planned = abs(occurrence.amount);
  const [amount, setAmount] = useState(() => centsToInput(planned));
  const [date, setDate] = useState(occurrence.date);
  const [error, setError] = useState<string | null>(null);
  const confirm = useMutation(trpc.recurring.confirm.mutationOptions());

  const today = todayIso();
  const cents = inputToCents(amount);
  const changed = cents !== planned;
  const kind =
    occurrence.type === "transfer"
      ? "Transfert"
      : occurrence.type === "income"
        ? "Revenu"
        : "Dépense";

  function onKey(key: KeypadKey) {
    setError(null);
    setAmount((current) => pressKey(current, key));
  }

  function submit() {
    setError(null);
    const checked = checkAmount(amount);
    if (!checked.ok) return setError(checked.message);
    confirm.mutate(
      {
        transactionId: occurrence.transactionId,
        // Seuls les champs modifiés sont envoyés : l'API garde sinon le prévu.
        ...(checked.cents !== planned ? { amount: checked.cents } : {}),
        ...(date !== occurrence.date ? { date } : {}),
      },
      {
        onSuccess: async (res) => {
          await invalidate();
          onConfirmed({ amount: res.amount, date: res.date });
        },
        onError: (e) => setError(errorMessage(e)),
      },
    );
  }

  const target =
    occurrence.type === "transfer"
      ? `${occurrence.accountName} vers ${occurrence.counterpartAccountName ?? "—"}`
      : occurrence.accountName;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      testID="fiche-echeance"
    >
      <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
        <View style={[styles.header, { borderColor: c.border }]}>
          <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
            Valider l&apos;échéance
          </Text>
          <Button label="Annuler" variant="ghost" onPress={onClose} testID="fermer-echeance" />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.info}>
            <Text style={[styles.label, { color: c.text }]} numberOfLines={2}>
              {occurrence.label}
            </Text>
            <Text style={[styles.sub, { color: c.textMuted }]}>
              {[kind, target, occurrence.ruleDescription].filter(Boolean).join(" · ")}
            </Text>
          </View>

          <View
            style={styles.amountBox}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`Montant réel : ${formatMoney(cents)}${
              changed ? `, prévu ${formatMoney(planned)}` : ", identique au montant prévu"
            }`}
            testID="montant-echeance"
          >
            <Text
              style={[styles.amountText, { color: cents > 0n ? c.text : c.textMuted }]}
              adjustsFontSizeToFit
              numberOfLines={1}
            >
              {formatMoney(cents)}
            </Text>
            <Text style={[styles.sub, { color: changed ? c.warning : c.textMuted }]}>
              {changed ? `Prévu : ${formatMoney(planned)}` : "Montant prévu"}
            </Text>
          </View>

          {occurrence.date !== today ? (
            <View style={styles.dates} accessibilityRole="radiogroup" accessibilityLabel="Date">
              <Chip
                label={`Prévue (${formatDate(occurrence.date)})`}
                accessibilityLabel={`Date prévue, ${formatDate(occurrence.date)}`}
                selected={date === occurrence.date}
                onPress={() => setDate(occurrence.date)}
                testID="echeance-date-prevue"
              />
              <Chip
                label="Aujourd'hui"
                selected={date === today}
                onPress={() => setDate(today)}
                testID="echeance-date-aujourdhui"
              />
            </View>
          ) : null}

          {error ? (
            <Text
              style={[styles.error, { color: c.danger }]}
              accessibilityRole="alert"
              testID="erreur-echeance"
            >
              {error}
            </Text>
          ) : null}

          <NumericKeypad onKey={onKey} onClear={() => setAmount("")} />
          <Button
            label={`Valider ${formatMoney(cents)}`}
            accessibilityLabel={`Valider l'échéance ${occurrence.label} pour ${formatMoney(cents)}`}
            onPress={submit}
            loading={confirm.isPending}
            disabled={cents <= 0n}
            testID="confirmer-echeance"
          />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[5],
    paddingVertical: spacing[2],
    borderBottomWidth: 1,
  },
  title: { fontSize: fontSize.lg, fontWeight: "600" },
  content: { padding: spacing[5], gap: spacing[4] },
  info: { gap: spacing[1] },
  label: { fontSize: fontSize.lg, fontWeight: "600" },
  sub: { fontSize: fontSize.sm },
  amountBox: { alignItems: "center", gap: spacing[1], paddingVertical: spacing[2] },
  amountText: { fontSize: fontSize["3xl"], fontWeight: "700", fontVariant: ["tabular-nums"] },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  error: {
    fontSize: fontSize.sm,
    borderRadius: radius.md,
  },
});
