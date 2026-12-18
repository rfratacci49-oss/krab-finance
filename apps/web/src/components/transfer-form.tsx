"use client";

import { useTRPC } from "@krab/api-client";
import { Button, SelectField, TextAreaField, TextField, useToast } from "@krab/ui-web";
import { transferCreateInput } from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { ArrowDown } from "lucide-react";
import { type FormEvent, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { NO_BANK_DATA_HINT } from "@/lib/hints";
import type { Account } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/** Transfert interne : ni dépense ni revenu (R8). */
export function TransferForm({
  accounts,
  defaultFromId,
  onDone,
}: {
  accounts: readonly Account[];
  defaultFromId?: string;
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const fromDefault = defaultFromId ?? accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id;
  const [fromAccountId, setFrom] = useState(fromDefault ?? "");
  const [toAccountId, setTo] = useState(accounts.find((a) => a.id !== fromDefault)?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [label, setLabel] = useState("Virement interne");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const transfer = useMutation(
    trpc.transaction.transfer.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Transfert enregistré", tone: "success" });
        onDone();
      },
    }),
  );

  const options = accounts.map((a) => ({ value: a.id, label: a.name }));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = transferCreateInput.safeParse({
      fromAccountId,
      toAccountId,
      amount,
      date,
      label: label.trim() || "Virement interne",
      note: note.trim() || null,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    transfer.mutate(parsed.data);
  }

  if (accounts.length < 2) {
    return (
      <p className="text-sm text-fg-muted">
        Il faut au moins deux comptes pour faire un transfert. Ajoute un livret ou un compte
        d&apos;épargne depuis la page Comptes.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <p className="text-sm text-fg-muted">
        Un transfert entre tes comptes n&apos;est compté ni en dépense ni en revenu. Vers un compte
        d&apos;épargne, il alimente l&apos;épargne du mois.
      </p>
      <SelectField
        label="Depuis"
        value={fromAccountId}
        onChange={(e) => setFrom(e.target.value)}
        options={options}
      />
      <ArrowDown className="mx-auto -my-2 size-4 text-fg-muted" aria-hidden />
      <SelectField
        label="Vers"
        value={toAccountId}
        onChange={(e) => setTo(e.target.value)}
        options={options}
        error={errors.toAccountId}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Montant (€)"
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={errors.amount}
          required
        />
        <TextField
          label="Date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={errors.date}
          required
        />
      </div>
      <TextField
        label="Libellé"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        hint={NO_BANK_DATA_HINT}
      />
      <TextAreaField
        label="Commentaire"
        placeholder="Facultatif"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        hint={NO_BANK_DATA_HINT}
      />
      {transfer.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(transfer.error, "Impossible d'enregistrer le transfert.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" loading={transfer.isPending}>
          Transférer
        </Button>
      </div>
    </form>
  );
}
