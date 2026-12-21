"use client";

import { useTRPC } from "@krab/api-client";
import { Badge, Button, Card, cn, useToast } from "@krab/ui-web";
import { plannedExpenseCreateInput, plannedExpenseUpdateInput } from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { Check, Pencil, Plus, ShoppingCart, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { money, moneyInputValue } from "@/lib/format";
import type { ProjectDetail } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

type PlannedExpense = ProjectDetail["expenses"][number];

const input =
  "h-10 min-w-0 rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary aria-invalid:border-danger";

/**
 * Dépenses prévues d'un projet (ex. « Canapé », 80 €) : le budget du projet en est la somme.
 * Chaque ligne montre le réel des opérations qui lui sont rattachées.
 */
export function PlannedExpenses({
  project,
  onRecordPurchase,
}: {
  project: ProjectDetail;
  /** Ouvre la saisie d'une dépense pré-remplie à partir de la dépense prévue. */
  onRecordPurchase: (expense: PlannedExpense) => void;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);

  const add = useMutation(
    trpc.project.addExpense.mutationOptions({
      onSuccess: async () => {
        setName("");
        setAmount("");
        await invalidate();
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const remove = useMutation(
    trpc.project.deleteExpense.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Dépense prévue supprimée", tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const parsed = plannedExpenseCreateInput.safeParse({
      projectId: project.id,
      name,
      amount: amount || "0",
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    add.mutate(parsed.data);
  }

  const isEnvelope = project.kind === "envelope";
  return (
    <Card className="flex flex-col gap-4">
      {project.expenses.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {isEnvelope
            ? "Aucun montant réservé pour l'instant. Ajoute ce que tu mets de côté : la réserve en sera la somme."
            : "Aucune dépense prévue pour l'instant. Ajoute ce que tu comptes acheter : le budget du projet en sera la somme."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {project.expenses.map((e) =>
            editing === e.id ? (
              <EditRow key={e.id} expense={e} onDone={() => setEditing(null)} />
            ) : (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <div className="min-w-40 flex-1">
                  <p className="truncate text-sm font-medium">{e.name}</p>
                  <p className="text-xs text-fg-muted tabular-nums">
                    {isEnvelope ? "Réservé" : "Prévu"} {money(e.planned)}
                    {e.spent !== 0n ? (
                      <>
                        {" · "}
                        <span className={cn(e.remaining < 0n && "font-medium text-expense")}>
                          {isEnvelope ? "utilisé" : "payé"} {money(e.spent)}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
                {e.spent !== 0n ? (
                  <Badge tone={e.remaining < 0n ? "expense" : "income"}>
                    {e.remaining < 0n ? "Dépassé" : isEnvelope ? "Utilisé" : "Payé"}
                  </Badge>
                ) : (
                  <Badge>{isEnvelope ? "Disponible" : "À payer"}</Badge>
                )}
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    className="h-8 px-2"
                    onClick={() => onRecordPurchase(e)}
                    aria-label={`Enregistrer l'achat : ${e.name}`}
                    title="Enregistrer l'achat"
                  >
                    <ShoppingCart className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-8 px-2"
                    onClick={() => setEditing(e.id)}
                    aria-label={`Modifier ${e.name}`}
                    title="Modifier"
                  >
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-8 px-2 text-danger"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate({ id: e.id })}
                    aria-label={`Supprimer ${e.name}`}
                    title="Supprimer"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {project.unplannedSpent !== 0n ? (
        <p className="flex justify-between gap-2 text-sm text-fg-muted">
          <span>
            {isEnvelope ? "Dépenses hors montants réservés" : "Achats hors dépenses prévues"}
          </span>
          <span className="font-medium tabular-nums text-fg">{money(project.unplannedSpent)}</span>
        </p>
      ) : null}
      <form
        onSubmit={onAdd}
        className="flex flex-col gap-2 border-t border-border pt-4"
        noValidate
        aria-label={isEnvelope ? "Nouveau montant réservé" : "Nouvelle dépense prévue"}
      >
        <div className="flex flex-wrap gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isEnvelope ? "Ex. Anniversaires" : "Ex. Canapé"}
            aria-label={isEnvelope ? "Nom du montant réservé" : "Nom de la dépense prévue"}
            aria-invalid={errors.name ? true : undefined}
            maxLength={60}
            className={cn(input, "flex-1 basis-40")}
          />
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            placeholder="0,00 €"
            aria-label={isEnvelope ? "Montant réservé (€)" : "Montant prévu (€)"}
            aria-invalid={errors.amount ? true : undefined}
            className={cn(input, "w-28 text-right tabular-nums")}
          />
          <Button type="submit" variant="secondary" loading={add.isPending}>
            <Plus className="size-4" aria-hidden /> Ajouter
          </Button>
        </div>
        {errors.name || errors.amount ? (
          <p className="text-xs text-danger" role="alert">
            {errors.name ?? errors.amount}
          </p>
        ) : null}
      </form>
    </Card>
  );
}

function EditRow({ expense, onDone }: { expense: PlannedExpense; onDone: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [name, setName] = useState(expense.name);
  const [amount, setAmount] = useState(moneyInputValue(expense.planned));
  const [error, setError] = useState<string | null>(null);
  const update = useMutation(
    trpc.project.updateExpense.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        onDone();
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = plannedExpenseUpdateInput.safeParse({
      id: expense.id,
      name,
      amount: amount || "0",
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Saisie invalide");
    setError(null);
    update.mutate(parsed.data);
  }

  return (
    <li className="py-3">
      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2" noValidate>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Nom de la dépense prévue"
          maxLength={60}
          className={cn(input, "flex-1 basis-40")}
          data-autofocus
        />
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          aria-label="Montant prévu (€)"
          className={cn(input, "w-28 text-right tabular-nums")}
        />
        <Button
          type="submit"
          variant="secondary"
          className="h-10 px-3"
          loading={update.isPending}
          aria-label="Enregistrer"
        >
          <Check className="size-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-10 px-3"
          onClick={onDone}
          aria-label="Annuler"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </form>
      {error ? (
        <p className="mt-1 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}
