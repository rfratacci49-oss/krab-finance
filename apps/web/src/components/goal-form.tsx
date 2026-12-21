"use client";

import { useTRPC } from "@krab/api-client";
import { Button, SegmentedControl, SelectField, TextField, useToast } from "@krab/ui-web";
import { ACCOUNT_TYPE_LABELS, goalCreateInput } from "@krab/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { projectLabel } from "@/components/project-progress";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { moneyInputValue, todayIso } from "@/lib/format";
import type { Goal } from "@/lib/types";

type Source = "account" | "manual";

const SAVINGS_TYPES = new Set(["savings", "savings_regulated"]);

/**
 * Création ou modification d'un objectif d'épargne (G1, G2). Une seule source de progression :
 * un compte lié (part de son solde) OU un montant déjà mis de côté, saisi à la main.
 */
export function GoalForm({ goal, onDone }: { goal?: Goal; onDone: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const queryClient = useQueryClient();
  const accounts = useQuery(trpc.account.list.queryOptions());
  const projects = useQuery(trpc.project.list.queryOptions());

  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? moneyInputValue(goal.targetAmount) : "");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [source, setSource] = useState<Source>(goal?.source ?? "account");
  const [accountId, setAccountId] = useState(
    goal && !goal.accountUnavailable ? (goal.accountId ?? "") : "",
  );
  const [manual, setManual] = useState(
    goal?.manualAmount != null ? moneyInputValue(goal.manualAmount) : "",
  );
  const [projectId, setProjectId] = useState(goal?.projectId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Comptes proposés : livrets et comptes d'épargne d'abord.
  const accountOptions = [...(accounts.data ?? [])].sort(
    (a, b) => Number(SAVINGS_TYPES.has(b.type)) - Number(SAVINGS_TYPES.has(a.type)),
  );
  const accountMissing = Boolean(goal?.accountUnavailable);
  // Compte par défaut : le premier compte d'épargne (choix explicite de l'utilisateur sinon).
  const selectedAccount =
    accountId || (goal ? "" : (accountOptions.find((a) => SAVINGS_TYPES.has(a.type))?.id ?? ""));

  const onSuccess = async (g: Goal) => {
    await queryClient.invalidateQueries({ queryKey: trpc.goal.pathKey() });
    toast({ message: `Objectif « ${g.name} » ${goal ? "modifié" : "créé"}`, tone: "success" });
    onDone();
  };
  const create = useMutation(trpc.goal.create.mutationOptions({ onSuccess }));
  const update = useMutation(trpc.goal.update.mutationOptions({ onSuccess }));
  const mutation = goal ? update : create;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const values = {
      name,
      targetAmount: target.trim() || "0",
      targetDate: targetDate || null,
      accountId: source === "account" ? selectedAccount || null : null,
      manualAmount: source === "manual" ? manual.trim() || "0" : null,
      projectId: projectId || null,
    };
    const parsed = goalCreateInput.safeParse(values);
    const extra: Record<string, string> = {};
    if (source === "account" && !values.accountId) extra.accountId = "Choisis le compte lié";
    if (targetDate && targetDate < todayIso() && targetDate !== goal?.targetDate) {
      extra.targetDate = "La date cible doit être dans le futur";
    }
    if (!parsed.success || Object.keys(extra).length) {
      return setErrors({ ...(parsed.success ? {} : fieldErrors(parsed.error.issues)), ...extra });
    }
    setErrors({});
    if (goal) {
      // Avec un compte, on n'envoie pas de montant saisi (l'API l'efface) ; sans compte, on
      // détache explicitement le compte (`accountId: null`).
      const { manualAmount, ...rest } = parsed.data;
      update.mutate(
        source === "account"
          ? { id: goal.id, ...rest }
          : { id: goal.id, ...rest, accountId: null, manualAmount },
      );
    } else {
      create.mutate(parsed.data);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <TextField
        label="Nom"
        placeholder="Ex. Voyage au Japon"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        maxLength={80}
        required
        data-autofocus
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Montant cible (€)"
          inputMode="decimal"
          placeholder="0,00"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          error={errors.targetAmount}
          required
        />
        <TextField
          label="Date cible (facultatif)"
          type="date"
          min={todayIso()}
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          error={errors.targetDate}
          hint="Sert à calculer l'effort mensuel."
        />
      </div>

      <SegmentedControl<Source>
        label="Où est l'argent ?"
        value={source}
        onChange={setSource}
        options={[
          { value: "account", label: "Sur un compte" },
          { value: "manual", label: "Montant saisi" },
        ]}
      />
      {source === "account" ? (
        accounts.data && accounts.data.length === 0 ? (
          <p className="text-sm text-fg-muted">
            Aucun compte. Crée d&apos;abord ton livret dans Comptes, ou saisis le montant déjà mis
            de côté.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <SelectField
              label="Compte lié"
              value={selectedAccount}
              onChange={(e) => setAccountId(e.target.value)}
              error={
                errors.accountId ??
                (accounts.error ? "Impossible de charger tes comptes." : undefined)
              }
              disabled={accounts.isPending}
              options={[
                { value: "", label: accounts.isPending ? "Chargement…" : "Choisis un compte" },
                ...accountOptions.map((a) => ({
                  value: a.id,
                  label: `${a.name} (${ACCOUNT_TYPE_LABELS[a.type]})`,
                })),
              ]}
            />
            <p className="text-xs text-fg-muted">
              {accountMissing
                ? "L'ancien compte lié est archivé ou supprimé : choisis-en un autre."
                : "Le solde de ce compte remplit ses objectifs par ordre de priorité."}
            </p>
          </div>
        )
      ) : (
        <TextField
          label="Déjà mis de côté (€)"
          inputMode="decimal"
          placeholder="0,00"
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          error={errors.manualAmount}
          hint="Montant déclaratif, hors soldes. Si l'argent est sur un compte suivi, lie plutôt ce compte."
        />
      )}

      <SelectField
        label="Projet ou enveloppe financé (facultatif)"
        value={projectId}
        onChange={(e) => setProjectId(e.target.value)}
        options={[
          { value: "", label: "Aucun" },
          ...(projects.data ?? []).map((p) => ({ value: p.id, label: projectLabel(p) })),
          ...(goal?.projectId &&
          goal.projectName &&
          !projects.data?.some((p) => p.id === goal.projectId)
            ? [{ value: goal.projectId, label: goal.projectName }]
            : []),
        ]}
      />

      {mutation.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(
            mutation.error,
            goal ? "Impossible de modifier l'objectif." : "Impossible de créer l'objectif.",
          )}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" loading={mutation.isPending}>
          {goal ? "Enregistrer" : "Créer l'objectif"}
        </Button>
      </div>
    </form>
  );
}
