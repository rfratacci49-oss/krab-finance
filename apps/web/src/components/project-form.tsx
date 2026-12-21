"use client";

import { useTRPC } from "@krab/api-client";
import {
  Button,
  CheckboxField,
  SelectField,
  TextAreaField,
  TextField,
  useToast,
} from "@krab/ui-web";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type ProjectKind,
  plannedExpenseInput,
  projectCreateInput,
} from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { money, todayIso } from "@/lib/format";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/**
 * Création d'un projet (P4) ou d'une enveloppe : pas de budget fixe, des montants prévus dont il
 * est la somme. Un projet est daté ; une enveloppe est une réserve sans date ni statut à suivre.
 */
export function ProjectForm({
  kind = "project",
  onDone,
}: {
  kind?: ProjectKind;
  onDone: (id?: string) => void;
}) {
  const isEnvelope = kind === "envelope";
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState("");
  const [status, setStatus] = useState<(typeof PROJECT_STATUSES)[number]>("planned");
  const [counts, setCounts] = useState(true);
  const [color, setColor] = useState("#0ea5e9");
  const [expenses, setExpenses] = useState<{ name: string; amount: bigint }[]>([]);
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation(
    trpc.project.create.mutationOptions({
      onSuccess: async (p) => {
        await invalidate();
        toast({
          message: `${isEnvelope ? "Enveloppe" : "Projet"} « ${p.name} » créé${isEnvelope ? "e" : ""}`,
          tone: "success",
        });
        onDone(p.id);
      },
    }),
  );

  function addExpense() {
    const parsed = plannedExpenseInput.safeParse({ name: newName, amount: newAmount || "0" });
    if (!parsed.success)
      return setExpenseError(parsed.error.issues[0]?.message ?? "Saisie invalide");
    if (expenses.length >= 50) return setExpenseError("50 dépenses prévues au plus");
    setExpenseError(null);
    setExpenses([...expenses, parsed.data]);
    setNewName("");
    setNewAmount("");
  }
  const total = expenses.reduce((a, e) => a + e.amount, 0n);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = projectCreateInput.safeParse({
      kind,
      name,
      description: description.trim() || null,
      // Une enveloppe est disponible dès sa création, sans échéance.
      startDate: isEnvelope ? todayIso() : startDate,
      endDate: isEnvelope ? null : endDate || null,
      status: isEnvelope ? "active" : status,
      countsInMonthlyBudget: counts,
      color,
      expenses,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    create.mutate(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <TextField
        label="Nom"
        placeholder={isEnvelope ? "Ex. Cadeaux" : "Ex. Déménagement"}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        required
        data-autofocus
      />
      <TextAreaField
        label="Description"
        placeholder="Facultatif"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      {isEnvelope ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Début"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            error={errors.startDate}
            required
          />
          <TextField
            label="Fin (facultatif)"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            error={errors.endDate}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        {isEnvelope ? (
          <div />
        ) : (
          <SelectField
            label="Statut"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            options={PROJECT_STATUSES.filter((s) => s !== "archived").map((s) => ({
              value: s,
              label: PROJECT_STATUS_LABELS[s],
            }))}
          />
        )}
        <TextField
          label="Couleur"
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="w-24"
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">
          {isEnvelope ? "Montants réservés" : "Dépenses prévues"}
        </legend>
        {expenses.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {expenses.map((e, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5 pr-1.5 pl-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                <span className="tabular-nums">{money(e.amount)}</span>
                <button
                  type="button"
                  onClick={() => setExpenses(expenses.filter((_, j) => j !== i))}
                  className="rounded-full p-1 text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label={`Retirer ${e.name}`}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
            <li className="flex justify-between gap-2 py-1.5 pr-9 pl-3 text-sm font-semibold">
              <span>{isEnvelope ? "Total réservé" : "Total prévu"}</span>
              <span className="tabular-nums">{money(total)}</span>
            </li>
          </ul>
        ) : (
          <p className="text-xs text-fg-muted">
            {isEnvelope
              ? "Ex. Anniversaires 200 €, Noël 300 €… La réserve est la somme de ces montants ; tu pourras en ajouter plus tard."
              : "Ex. Canapé 80 €, Four 250 €… Le budget du projet est la somme de ses dépenses prévues ; tu pourras en ajouter plus tard."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addExpense();
              }
            }}
            placeholder={isEnvelope ? "Ex. Anniversaires" : "Ex. Canapé"}
            aria-label={isEnvelope ? "Nom du montant réservé" : "Nom de la dépense prévue"}
            maxLength={60}
            className="h-10 min-w-0 flex-1 basis-40 rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary"
          />
          <input
            value={newAmount}
            onChange={(e) => setNewAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addExpense();
              }
            }}
            inputMode="decimal"
            placeholder="0,00 €"
            aria-label={isEnvelope ? "Montant réservé (€)" : "Montant prévu (€)"}
            className="h-10 w-28 rounded-lg border border-border bg-surface px-3 text-right text-sm tabular-nums placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary"
          />
          <Button type="button" variant="secondary" onClick={addExpense}>
            <Plus className="size-4" aria-hidden /> Ajouter
          </Button>
        </div>
        {expenseError ? (
          <p className="text-xs text-danger" role="alert">
            {expenseError}
          </p>
        ) : null}
      </fieldset>

      {isEnvelope ? (
        <p className="text-xs text-fg-muted">
          Tu pourras l&apos;alimenter chaque mois depuis l&apos;onglet Budgets. Ce que tu paies
          depuis l&apos;enveloppe ne fait pas baisser le budget du mois : l&apos;argent a déjà été
          mis de côté.
        </p>
      ) : (
        <CheckboxField
          label="Compte dans le budget mensuel"
          hint="Décoche pour un projet financé par l'épargne : ses dépenses ne consommeront pas les postes du budget du mois."
          checked={counts}
          onChange={(e) => setCounts(e.target.checked)}
        />
      )}

      {create.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(
            create.error,
            isEnvelope ? "Impossible de créer l'enveloppe." : "Impossible de créer le projet.",
          )}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Annuler
        </Button>
        <Button type="submit" loading={create.isPending}>
          {isEnvelope ? "Créer l'enveloppe" : "Créer le projet"}
        </Button>
      </div>
    </form>
  );
}
