"use client";

import { useTRPC } from "@krab/api-client";
import { Button, ConfirmDialog, TextAreaField, TextField, useToast } from "@krab/ui-web";
import { balanceAdjustmentInput } from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { formatDate, money, signedMoney, todayIso } from "@/lib/format";
import { NO_BANK_DATA_HINT } from "@/lib/hints";
import type { Account } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

type Parsed = ReturnType<typeof balanceAdjustmentInput.parse>;

/** P6 — Rapprocher un solde : l'écart devient une écriture d'ajustement (R20). */
export function AdjustBalanceForm({ account, onDone }: { account: Account; onDone: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [target, setTarget] = useState("");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Parsed | null>(null);

  const adjust = useMutation(
    trpc.transaction.adjustBalance.mutationOptions({
      onSuccess: async (res) => {
        setPending(null);
        await invalidate();
        toast({
          message: res.adjusted
            ? `Ajustement de ${signedMoney(res.diff)} enregistré`
            : "Le solde était déjà à jour : aucun ajustement",
          tone: "success",
        });
        onDone();
      },
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = balanceAdjustmentInput.safeParse({
      accountId: account.id,
      targetBalance: target,
      date,
      note: note.trim() || null,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setPending(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="rounded-lg bg-surface-muted px-4 py-3">
        <p className="text-xs text-fg-muted">Solde actuel dans Krab Finance</p>
        <p className="text-xl font-semibold tabular-nums">{money(account.currentBalance)}</p>
      </div>
      <TextField
        label="Solde réel constaté (€)"
        hint="Le solde affiché par ta banque. Peut être négatif (ex. -12,50)."
        inputMode="decimal"
        placeholder="0,00"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        error={errors.targetBalance}
        required
        data-autofocus
      />
      <TextField
        label="Date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={errors.date}
      />
      <TextAreaField
        label="Commentaire"
        placeholder="Facultatif"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        hint={NO_BANK_DATA_HINT}
      />
      <p className="text-xs text-fg-muted">
        L&apos;écart est enregistré comme un ajustement, visible dans l&apos;historique et exclu des
        statistiques de revenus et de dépenses.
      </p>
      {adjust.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(adjust.error, "Impossible d'ajuster le solde.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit">Ajuster le solde</Button>
      </div>
      <ConfirmDialog
        open={!!pending}
        tone="primary"
        title="Confirmer l'ajustement ?"
        description={
          pending ? (
            <>
              Le solde de « {account.name} » passera de {money(account.currentBalance)} à{" "}
              <strong className="text-fg">{money(pending.targetBalance)}</strong> au{" "}
              {formatDate(pending.date)}.
            </>
          ) : undefined
        }
        confirmLabel="Ajuster"
        loading={adjust.isPending}
        onConfirm={() => pending && adjust.mutate(pending)}
        onClose={() => setPending(null)}
      />
    </form>
  );
}
