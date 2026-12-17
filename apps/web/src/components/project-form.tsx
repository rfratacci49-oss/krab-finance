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
import { PROJECT_STATUSES, PROJECT_STATUS_LABELS, projectCreateInput } from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/** Création d'un projet (budget éphémère, P4). */
export function ProjectForm({ onDone }: { onDone: (id?: string) => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [target, setTarget] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState("");
  const [status, setStatus] = useState<(typeof PROJECT_STATUSES)[number]>("planned");
  const [counts, setCounts] = useState(true);
  const [color, setColor] = useState("#0ea5e9");
  const [categories, setCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const create = useMutation(
    trpc.project.create.mutationOptions({
      onSuccess: async (p) => {
        await invalidate();
        toast({ message: `Projet « ${p.name} » créé`, tone: "success" });
        onDone(p.id);
      },
    }),
  );

  function addCategory() {
    const v = newCategory.trim();
    if (v && !categories.includes(v) && categories.length < 20) setCategories([...categories, v]);
    setNewCategory("");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = projectCreateInput.safeParse({
      name,
      description: description.trim() || null,
      target: target || "0",
      startDate,
      endDate: endDate || null,
      status,
      countsInMonthlyBudget: counts,
      color,
      categories,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    create.mutate(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <TextField
        label="Nom"
        placeholder="Ex. Vacances en Bretagne"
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
      <TextField
        label="Budget cible (€)"
        inputMode="decimal"
        placeholder="0,00"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        error={errors.target}
      />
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
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <SelectField
          label="Statut"
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          options={PROJECT_STATUSES.filter((s) => s !== "archived").map((s) => ({
            value: s,
            label: PROJECT_STATUS_LABELS[s],
          }))}
        />
        <TextField
          label="Couleur"
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="w-24"
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Catégories du projet</legend>
        {categories.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <li
                key={c}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted py-0.5 pr-1 pl-2.5 text-sm"
              >
                {c}
                <button
                  type="button"
                  onClick={() => setCategories(categories.filter((x) => x !== c))}
                  className="rounded-full p-0.5 text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label={`Retirer ${c}`}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-muted">Ex. Transport, Hébergement, Activités…</p>
        )}
        <div className="flex gap-2">
          <input
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCategory();
              }
            }}
            placeholder="Nouvelle catégorie"
            aria-label="Nouvelle catégorie de projet"
            maxLength={60}
            className="h-10 flex-1 rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary"
          />
          <Button type="button" variant="secondary" onClick={addCategory}>
            <Plus className="size-4" aria-hidden /> Ajouter
          </Button>
        </div>
      </fieldset>

      <CheckboxField
        label="Compte dans le budget mensuel"
        hint="Décoche pour un projet financé par l'épargne : ses dépenses ne consommeront pas les enveloppes du mois."
        checked={counts}
        onChange={(e) => setCounts(e.target.checked)}
      />

      {create.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(create.error, "Impossible de créer le projet.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Annuler
        </Button>
        <Button type="submit" loading={create.isPending}>
          Créer le projet
        </Button>
      </div>
    </form>
  );
}
