import { useTRPC } from "@krab/api-client";
import { formatMoney } from "@krab/domain";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "@/errors";
import { useInvalidateFinance } from "@/invalidate";
import { occurrenceState, occurrenceStatusText, sortOccurrences } from "@/recurring";
import { type Palette, fontSize, radius, spacing, useTheme } from "@/theme";
import type { Occurrence } from "@/types";
import { Button } from "./Button";
import { OccurrenceConfirmSheet } from "./OccurrenceConfirmSheet";
import type { SnackbarMessage } from "./Snackbar";
import { ErrorState } from "./StateViews";

interface Props {
  month: string;
  showMessage: (msg: SnackbarMessage) => void;
}

/**
 * Échéances récurrentes du mois (EPIC 9) : consultation, validation et « Ignorer » (annulable).
 * Les règles se créent et se modifient sur le Web.
 */
export function UpcomingSection({ month, showMessage }: Props) {
  const c = useTheme();
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const [confirming, setConfirming] = useState<Occurrence | null>(null);
  const upcoming = useQuery(trpc.recurring.upcoming.queryOptions({ month }));
  const empty = upcoming.data?.items.length === 0;
  // Sans échéance ce mois-ci : existe-t-il au moins une règle ? (message différent)
  const rules = useQuery({ ...trpc.recurring.list.queryOptions(), enabled: empty });
  const items = useMemo(() => sortOccurrences(upcoming.data?.items ?? []), [upcoming.data]);

  const skip = useMutation(trpc.recurring.skip.mutationOptions());
  const restore = useMutation(
    trpc.transaction.restore.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        showMessage({ message: "Échéance rétablie", tone: "success" });
      },
      onError: (e) => showMessage({ message: errorMessage(e), tone: "error" }),
    }),
  );

  function ignore(o: Occurrence) {
    skip.mutate(
      { transactionId: o.transactionId },
      {
        onSuccess: async () => {
          // Ignorer = suppression logique : `transaction.restore` la rétablit.
          showMessage({
            message: `Échéance « ${o.label} » ignorée`,
            action: {
              label: "Annuler",
              onPress: () => restore.mutate({ id: o.transactionId }),
            },
          });
          await invalidate();
        },
        onError: (e) => showMessage({ message: errorMessage(e), tone: "error" }),
      },
    );
  }

  let content;
  if (upcoming.isPending)
    content = (
      <ActivityIndicator
        color={c.primary}
        style={styles.loading}
        accessibilityLabel="Chargement des échéances"
      />
    );
  else if (upcoming.isError)
    content = <ErrorState error={upcoming.error} onRetry={() => void upcoming.refetch()} />;
  else if (items.length === 0)
    content = (
      <View
        style={[styles.empty, { backgroundColor: c.surface, borderColor: c.border }]}
        testID="echeances-vide"
      >
        <Text style={{ color: c.textMuted }}>
          {rules.data?.length !== 0
            ? "Aucune échéance ce mois-ci."
            : "Aucune transaction récurrente. Crée tes récurrences (loyer, salaire, abonnements…) depuis l'application Web : leurs échéances apparaîtront ici pour les valider en un geste."}
        </Text>
      </View>
    );
  else
    content = items.map((o) => (
      <OccurrenceRow
        key={o.transactionId}
        occurrence={o}
        skipping={skip.isPending && skip.variables?.transactionId === o.transactionId}
        onConfirm={() => setConfirming(o)}
        onSkip={() => ignore(o)}
      />
    ));

  const totals = upcoming.data?.totals;
  const summary = totals
    ? [
        `${totals.plannedCount} à valider`,
        totals.confirmedCount > 0 ? `${totals.confirmedCount} validée(s)` : null,
        totals.plannedExpense > 0n ? `${formatMoney(totals.plannedExpense)} de dépenses` : null,
        totals.plannedIncome > 0n ? `${formatMoney(totals.plannedIncome)} de revenus` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <View style={styles.section} testID="echeances">
      <Text style={[styles.sectionTitle, { color: c.textMuted }]} accessibilityRole="header">
        Échéances du mois
      </Text>
      {summary && items.length > 0 ? (
        <Text style={[styles.summary, { color: c.textMuted }]} testID="echeances-resume">
          {summary}
        </Text>
      ) : null}
      {content}
      {confirming ? (
        <OccurrenceConfirmSheet
          occurrence={confirming}
          onClose={() => setConfirming(null)}
          onConfirmed={({ amount }) => {
            const label = confirming.label;
            setConfirming(null);
            showMessage({
              message: `« ${label} » validée : ${formatMoney(amount, { signDisplay: "exceptZero" })}`,
              tone: "success",
            });
          }}
        />
      ) : null}
    </View>
  );
}

function stateColor(o: Occurrence, c: Palette) {
  const state = occurrenceState(o);
  if (state === "overdue") return c.warning;
  if (state === "confirmed") return c.income;
  return c.textMuted;
}

function amountColor(o: Occurrence, c: Palette) {
  if (o.type === "transfer") return c.transfer;
  return o.amount < 0n ? c.expense : c.income;
}

function OccurrenceRow({
  occurrence: o,
  skipping,
  onConfirm,
  onSkip,
}: {
  occurrence: Occurrence;
  skipping: boolean;
  onConfirm: () => void;
  onSkip: () => void;
}) {
  const c = useTheme();
  const state = occurrenceState(o);
  const amount = formatMoney(o.amount, { signDisplay: "exceptZero" });
  const status = occurrenceStatusText(o);
  const where =
    o.type === "transfer" ? `Transfert vers ${o.counterpartAccountName ?? "—"}` : o.accountName;
  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: c.surface,
          borderColor: state === "overdue" ? c.warning : c.border,
          opacity: state === "confirmed" ? 0.75 : 1,
        },
      ]}
      testID={`echeance-${o.transactionId}`}
    >
      <View
        style={styles.rowTop}
        accessible
        accessibilityLabel={`${o.label}, ${amount}, ${status}, ${where}`}
      >
        <View style={styles.rowText}>
          <Text style={[styles.label, { color: c.text }]} numberOfLines={1}>
            {o.label}
          </Text>
          <Text style={[styles.status, { color: stateColor(o, c) }]}>
            {state === "overdue" ? "▲ " : state === "confirmed" ? "✓ " : ""}
            {status}
          </Text>
          <Text style={[styles.sub, { color: c.textMuted }]} numberOfLines={1}>
            {where}
          </Text>
        </View>
        <Text style={[styles.amount, { color: amountColor(o, c) }]}>{amount}</Text>
      </View>
      {state === "confirmed" ? null : (
        <View style={styles.actions}>
          <Button
            label="Ignorer"
            variant="secondary"
            onPress={onSkip}
            loading={skipping}
            accessibilityLabel={`Ignorer l'échéance ${o.label}`}
            accessibilityHint="Pourra être annulé juste après"
            style={styles.flex}
            testID={`ignorer-echeance-${o.transactionId}`}
          />
          <Button
            label="Valider"
            onPress={onConfirm}
            accessibilityLabel={`Valider l'échéance ${o.label}`}
            accessibilityHint="Ouvre la confirmation, montant ajustable"
            style={styles.flex}
            testID={`valider-echeance-${o.transactionId}`}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing[2], marginTop: spacing[4] },
  sectionTitle: { fontSize: fontSize.sm, fontWeight: "600", textTransform: "uppercase" },
  summary: { fontSize: fontSize.sm },
  loading: { paddingVertical: spacing[4] },
  empty: { borderRadius: radius.lg, borderWidth: 1, padding: spacing[4] },
  flex: { flex: 1 },
  row: { borderRadius: radius.lg, borderWidth: 1, padding: spacing[4], gap: spacing[3] },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  rowText: { flex: 1, gap: 2 },
  label: { fontSize: fontSize.base, fontWeight: "500" },
  status: { fontSize: fontSize.sm, fontWeight: "500" },
  sub: { fontSize: fontSize.xs },
  amount: { fontSize: fontSize.base, fontWeight: "600", fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", gap: spacing[2] },
});
