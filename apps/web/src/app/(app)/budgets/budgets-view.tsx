"use client";

import { useTRPC } from "@krab/api-client";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ProgressBar,
  SelectField,
  Sheet,
  Skeleton,
  TextAreaField,
  TextField,
  cn,
  useToast,
} from "@krab/ui-web";
import { budgetLineInput } from "@krab/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { FormReferences } from "@/components/form-references";
import { MonthSwitcher } from "@/components/month-switcher";
import { QueryError } from "@/components/query-error";
import { UpcomingOccurrences } from "@/components/upcoming-occurrences";
import { categoryOptions } from "@/lib/categories";
import { errorMessage, fieldErrors } from "@/lib/errors";
import {
  bpToPercent,
  currentMonth,
  formatBp,
  formatMonth,
  money,
  moneyInputValue,
} from "@/lib/format";
import type { Budget, BudgetLine, Category } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";
import { PageHeader } from "../page-header";

const GROUPS: { key: BudgetLine["group"]; title: string; consumedLabel: string }[] = [
  { key: "income", title: "Revenus", consumedLabel: "Reçu" },
  { key: "fixed", title: "Charges fixes", consumedLabel: "Payé" },
  { key: "variable", title: "Dépenses variables", consumedLabel: "Dépensé" },
  { key: "savings", title: "Épargne", consumedLabel: "Épargné" },
  { key: "envelope", title: "Versements dans les enveloppes", consumedLabel: "Mis de côté" },
];

const ROLLOVER_OPTIONS = [
  { value: "none", label: "Pas de report" },
  { value: "carry_remaining", label: "Reporter le reliquat positif" },
  { value: "carry_overspent", label: "Reporter le reliquat (positif ou dépassement)" },
];

export function BudgetsView() {
  const trpc = useTRPC();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [month, setMonth] = useState(params.get("month") ?? currentMonth());
  const [editing, setEditing] = useState<BudgetLine | "new" | null>(null);
  const [toDelete, setToDelete] = useState<BudgetLine | null>(null);
  const [incomeOpen, setIncomeOpen] = useState(false);

  useEffect(() => {
    router.replace(`${pathname}?month=${month}`, { scroll: false });
  }, [month, pathname, router]);

  const budget = useQuery(trpc.budget.get.queryOptions({ month }));
  const categories = useQuery(trpc.category.list.queryOptions());

  const copy = useMutation(
    trpc.budget.copyFromPrevious.mutationOptions({
      onSuccess: async (res) => {
        await invalidate();
        toast({
          message: `${res.copied} ${res.copied > 1 ? "lignes reprises" : "ligne reprise"} de ${formatMonth(String(res.from).slice(0, 7))}`,
          tone: "success",
        });
      },
    }),
  );
  const create = useMutation(trpc.budget.create.mutationOptions({ onSuccess: invalidate }));
  const remove = useMutation(
    trpc.budget.deleteLine.mutationOptions({
      onSuccess: async () => {
        setToDelete(null);
        await invalidate();
        toast({ message: "Ligne supprimée", tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  return (
    <>
      <PageHeader
        title="Budgets"
        description="Prépare et suis ton budget mensuel, poste par poste."
        action={<MonthSwitcher month={month} onChange={setMonth} />}
      />

      {budget.isPending ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
          <Skeleton className="h-48" />
        </div>
      ) : budget.error ? (
        <QueryError error={budget.error} what="le budget" onRetry={() => budget.refetch()} />
      ) : !budget.data ? (
        <>
          <EmptyState
            title={`Pas encore de budget pour ${formatMonth(month).toLowerCase()}`}
            description="Reprends les postes du mois précédent (montants et catégories, pas les dépenses) ou pars d'une page blanche."
            action={
              <div className="flex flex-col items-center gap-3">
                <div className="flex flex-wrap justify-center gap-2">
                  <Button loading={copy.isPending} onClick={() => copy.mutate({ month })}>
                    <Copy className="size-4" aria-hidden /> Reprendre le mois précédent
                  </Button>
                  <Button
                    variant="secondary"
                    loading={create.isPending}
                    onClick={() => create.mutate({ month })}
                  >
                    Créer un budget vide
                  </Button>
                </div>
                {copy.error ? (
                  <p role="alert" className="text-sm text-danger">
                    {copy.error.data?.code === "NOT_FOUND"
                      ? "Aucun budget précédent à reprendre : crée un budget vide."
                      : errorMessage(copy.error)}
                  </p>
                ) : null}
                {create.error ? (
                  <p role="alert" className="text-sm text-danger">
                    {errorMessage(create.error, "Impossible de créer le budget.")}
                  </p>
                ) : null}
              </div>
            }
          />
          <UpcomingOccurrences month={month} className="mt-6" />
        </>
      ) : (
        <>
          <Summary budget={budget.data} onEditIncome={() => setIncomeOpen(true)} />
          <UpcomingOccurrences month={month} className="mt-6" />
          <div className="mt-8 mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Postes du budget</h2>
            <Button onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden /> Ajouter une ligne
            </Button>
          </div>
          {budget.data.lines.length === 0 ? (
            <EmptyState
              title="Aucune ligne de budget"
              description="Ajoute tes revenus, charges fixes, postes de dépenses et objectifs d'épargne."
            />
          ) : (
            <div className="flex flex-col gap-6">
              {GROUPS.map((g) => {
                const lines = budget.data!.lines.filter((l) => l.group === g.key);
                if (!lines.length) return null;
                return (
                  <section key={g.key} aria-labelledby={`group-${g.key}`}>
                    <h3
                      id={`group-${g.key}`}
                      className="mb-2 px-1 text-sm font-medium text-fg-muted"
                    >
                      {g.title}
                    </h3>
                    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                      {lines.map((line) => (
                        <BudgetLineRow
                          key={line.id}
                          line={line}
                          consumedLabel={g.consumedLabel}
                          onEdit={() => setEditing(line)}
                          onDelete={() => setToDelete(line)}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      <Sheet
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nouvelle ligne de budget" : "Modifier la ligne"}
        description={formatMonth(month)}
      >
        {editing ? (
          <FormReferences queries={[categories]} what="les catégories">
            <LineForm
              key={editing === "new" ? "new" : editing.id}
              month={month}
              line={editing === "new" ? null : editing}
              categories={categories.data ?? []}
              onDone={() => setEditing(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <Sheet
        open={incomeOpen}
        onClose={() => setIncomeOpen(false)}
        title="Revenus prévus"
        description={formatMonth(month)}
      >
        {incomeOpen && budget.data ? (
          <ExpectedIncomeForm
            month={month}
            current={budget.data.period.expectedIncome}
            onDone={() => setIncomeOpen(false)}
          />
        ) : null}
      </Sheet>
      <ConfirmDialog
        open={!!toDelete}
        title={`Supprimer la ligne « ${toDelete?.name ?? ""} » ?`}
        description="Les transactions ne sont pas supprimées : elles apparaîtront « hors budget »."
        confirmLabel="Supprimer"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate({ id: toDelete.id })}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}

function SummaryItem({
  label,
  value,
  hint,
  highlight,
  action,
}: {
  label: string;
  value: string;
  hint?: string;
  highlight?: "warning" | "ok";
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-surface p-4",
        highlight === "warning" && "border-warning bg-warning/5",
        highlight === "ok" && "border-income/40",
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="text-xs font-medium text-fg-muted">{label}</p>
        {action}
      </div>
      <p
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums",
          highlight === "warning" && "text-warning",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-fg-muted">{hint}</p> : null}
    </div>
  );
}

function Summary({ budget, onEditIncome }: { budget: Budget; onEditIncome: () => void }) {
  const s = budget.summary;
  const unassigned = s.resteAAffecter !== 0n;
  return (
    <section
      aria-label="Récapitulatif du mois"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
    >
      <SummaryItem
        label="Revenus prévus"
        value={money(s.expectedIncome)}
        hint={budget.period.expectedIncome === null ? "Somme des lignes de revenus" : "Saisis"}
        action={
          <button
            type="button"
            onClick={onEditIncome}
            className="-m-1 rounded p-1 text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary"
            aria-label="Modifier les revenus prévus"
            title="Modifier"
          >
            <Pencil className="size-3.5" aria-hidden />
          </button>
        }
      />
      <SummaryItem label="Charges fixes" value={money(s.fixedCharges)} />
      <SummaryItem
        label="Reste à vivre"
        value={money(s.resteAVivre)}
        hint="Revenus − charges fixes"
      />
      <SummaryItem
        label="Reste à affecter"
        value={money(s.resteAAffecter)}
        hint={
          unassigned
            ? s.resteAAffecter > 0n
              ? "Objectif 0 € : affecte le reliquat"
              : "Objectif 0 € : budget supérieur aux revenus"
            : "Objectif atteint : tout est affecté"
        }
        highlight={unassigned ? "warning" : "ok"}
      />
      <SummaryItem label="Reste à dépenser" value={money(s.leftToSpend)} hint="Postes variables" />
      <SummaryItem
        label="Hors budget"
        value={money(s.unbudgeted)}
        hint="Dépenses sans poste"
        highlight={s.unbudgeted > 0n ? "warning" : undefined}
      />
    </section>
  );
}

function BudgetLineRow({
  line,
  consumedLabel,
  onEdit,
  onDelete,
}: {
  line: BudgetLine;
  consumedLabel: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  // Revenus et épargne : dépasser l'objectif est positif, la barre reste verte.
  const positiveGoal =
    line.group === "income" || line.group === "savings" || line.group === "envelope";
  const tone = positiveGoal ? "ok" : line.status;
  const iconBtn =
    "grid size-11 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary md:size-8";
  return (
    <li className="grid gap-x-6 gap-y-2 px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,1fr)_15rem_auto] lg:grid-cols-[minmax(0,1fr)_17rem_auto]">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: line.color ?? "var(--kf-primary)" }}
          aria-hidden
        />
        <div className="min-w-0">
          <p className="truncate font-medium">{line.name}</p>
          <p className="truncate text-xs text-fg-muted">
            {line.projectId
              ? "Versement dans l'enveloppe"
              : line.categoryName && line.categoryName !== line.name
                ? line.categoryName
                : line.categoryName
                  ? "Catégorie suivie"
                  : "Sans catégorie"}
            {line.rollover !== "none" ? " · report activé" : ""}
          </p>
        </div>
        {!positiveGoal && line.status === "over" ? <Badge tone="expense">Dépassé</Badge> : null}
        {!positiveGoal && line.status === "warning" ? <Badge tone="warning">≥ 80 %</Badge> : null}
      </div>
      <div className="flex flex-col justify-center gap-1">
        <ProgressBar
          percent={bpToPercent(line.consumedBp)}
          tone={tone}
          label={`${line.name} : ${formatBp(line.consumedBp)} ${consumedLabel.toLowerCase()}`}
        />
        <p className="truncate text-xs text-fg-muted tabular-nums">
          {consumedLabel} {money(line.consumed)} / {money(line.available)} ·{" "}
          {formatBp(line.consumedBp)}
        </p>
      </div>
      {/* Sous md, les actions passent sur leur propre ligne pour ne pas chevaucher les montants. */}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-end md:gap-4">
        <dl className="grid grid-cols-3 gap-2 text-right text-sm tabular-nums md:grid-cols-[6.5rem_5.5rem_6.5rem]">
          <div>
            <dt className="text-xs text-fg-muted">Prévu</dt>
            <dd className="font-medium">{money(line.planned)}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Report</dt>
            <dd className={cn(line.carryOver < 0n && "text-expense")}>
              {line.carryOver === 0n ? "—" : money(line.carryOver)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Restant</dt>
            <dd
              className={cn(
                "font-semibold",
                line.remaining < 0n && !positiveGoal && "text-expense",
              )}
            >
              {money(line.remaining)}
            </dd>
          </div>
        </dl>
        <div className="-mr-2 flex justify-end md:mr-0">
          <button
            type="button"
            className={iconBtn}
            onClick={onEdit}
            aria-label={`Modifier ${line.name}`}
            title="Modifier"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={cn(iconBtn, "hover:text-danger")}
            onClick={onDelete}
            aria-label={`Supprimer ${line.name}`}
            title="Supprimer"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </li>
  );
}

function LineForm({
  month,
  line,
  categories,
  onDone,
}: {
  month: string;
  line: BudgetLine | null;
  categories: readonly Category[];
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [name, setName] = useState(line?.name ?? "");
  /** Catégorie suivie, ou `env:<id>` pour un versement dans une enveloppe. */
  const [categoryId, setCategoryId] = useState(
    line?.projectId ? `env:${line.projectId}` : (line?.categoryId ?? ""),
  );
  const envelopesQuery = useQuery(trpc.project.list.queryOptions({ includeArchived: true }));
  // Enveloppes disponibles, plus celle déjà alimentée par la ligne même si elle est archivée.
  const envelopes = (envelopesQuery.data ?? []).filter(
    (p) => p.kind === "envelope" && (p.status !== "archived" || p.id === line?.projectId),
  );
  const envelopeId = categoryId.startsWith("env:") ? categoryId.slice(4) : null;
  const [planned, setPlanned] = useState(line ? moneyInputValue(line.planned) : "");
  const [rollover, setRollover] = useState<string>(line?.rollover ?? "none");
  const [color, setColor] = useState(line?.color ?? "#4f46e5");
  const [note, setNote] = useState(line?.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const upsert = useMutation(
    trpc.budget.upsertLine.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: line ? "Ligne modifiée" : "Ligne ajoutée", tone: "success" });
        onDone();
      },
    }),
  );

  const expense = categoryOptions(categories, "expense");
  const income = categoryOptions(categories, "income");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = budgetLineInput.safeParse({
      id: line?.id,
      month,
      name,
      categoryId: envelopeId ? null : categoryId || null,
      projectId: envelopeId,
      planned,
      rollover: envelopeId ? "none" : rollover,
      color,
      note: note.trim() || null,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    upsert.mutate(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <SelectField
        label="Catégorie suivie"
        value={categoryId}
        onChange={(e) => {
          setCategoryId(e.target.value);
          const cat = categories.find((c) => c.id === e.target.value);
          const env = envelopes.find((p) => `env:${p.id}` === e.target.value);
          if (cat && !name.trim()) setName(cat.name);
          if (env && !name.trim()) setName(env.name);
          if (cat?.color && !line) setColor(cat.color);
          if (env?.color && !line) setColor(env.color);
        }}
        options={[
          { value: "", label: "Aucune (ligne libre)" },
          ...expense.map((o) => ({ ...o, label: `Dépense · ${o.label.trim()}` })),
          ...income.map((o) => ({ ...o, label: `Revenu · ${o.label.trim()}` })),
          ...envelopes.map((p) => ({ value: `env:${p.id}`, label: `Enveloppe · ${p.name}` })),
        ]}
      />
      <p className="-mt-2 text-xs text-fg-muted">
        {envelopeId
          ? "Le montant est mis de côté dans l'enveloppe ce mois-ci. Les dépenses payées depuis l'enveloppe ne feront pas baisser le budget du mois."
          : "La ligne suit la catégorie et ses sous-catégories. Son groupe (charges fixes, variables, épargne, revenus) vient de la catégorie. Choisis une enveloppe pour y verser de l'argent."}
      </p>
      <TextField
        label="Nom"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        required
      />
      <TextField
        label={envelopeId ? "Montant versé (€)" : "Montant prévu (€)"}
        inputMode="decimal"
        placeholder="0,00"
        value={planned}
        onChange={(e) => setPlanned(e.target.value)}
        error={errors.planned}
        required
      />
      {envelopeId ? null : (
        <SelectField
          label="Report du reliquat sur le mois suivant"
          value={rollover}
          onChange={(e) => setRollover(e.target.value)}
          options={ROLLOVER_OPTIONS}
        />
      )}
      <TextField
        label="Couleur"
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        className="max-w-32"
      />
      <TextAreaField
        label="Note"
        placeholder="Facultatif"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {upsert.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(upsert.error, "Impossible d'enregistrer la ligne.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" loading={upsert.isPending}>
          {line ? "Enregistrer" : "Ajouter"}
        </Button>
      </div>
    </form>
  );
}

function ExpectedIncomeForm({
  month,
  current,
  onDone,
}: {
  month: string;
  current: bigint | null;
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const [value, setValue] = useState(current === null ? "" : moneyInputValue(current));
  const set = useMutation(
    trpc.budget.setExpectedIncome.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        onDone();
      },
    }),
  );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        set.mutate({ month, amount: value.trim() ? value : null });
      }}
    >
      <TextField
        label="Revenus prévus (€)"
        hint="Laisse vide pour utiliser la somme des lignes de revenus."
        inputMode="decimal"
        placeholder="0,00"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        data-autofocus
      />
      {set.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(set.error, "Montant invalide.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" loading={set.isPending}>
          Enregistrer
        </Button>
      </div>
    </form>
  );
}
