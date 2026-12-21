"use client";

import { useTRPC } from "@krab/api-client";
import { abs, parseMoney, sum } from "@krab/domain";
import {
  Button,
  SegmentedControl,
  SelectField,
  TextAreaField,
  TextField,
  cn,
  useToast,
} from "@krab/ui-web";
import { transactionCreateInput, transactionUpdateInput } from "@krab/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Split, Trash2 } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { projectLabel } from "@/components/project-progress";
import { categoryOptions } from "@/lib/categories";
import { errorCode, errorMessage, fieldErrors } from "@/lib/errors";
import { formatDate, money, moneyInputValue, todayIso } from "@/lib/format";
import { NO_BANK_DATA_HINT } from "@/lib/hints";
import type { Account, Category, Project, TransactionItem } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

type TxType = "expense" | "income" | "refund";
interface Line {
  key: number;
  amount: string;
  categoryId: string;
  projectId: string;
  /** Non éditables ici, mais conservés en modification (sinon perdus à l'enregistrement). */
  projectCategoryId: string;
  note: string | null;
}

const TYPE_OPTIONS: { value: TxType; label: string; activeClassName: string }[] = [
  { value: "expense", label: "Dépense", activeClassName: "text-expense" },
  { value: "income", label: "Revenu", activeClassName: "text-income" },
  { value: "refund", label: "Remboursement", activeClassName: "text-income" },
];

/** Saisie partielle : « » → 0, saisie invalide → null (pas de calcul). */
function tryParse(value: string): bigint | null {
  if (!value.trim()) return 0n;
  try {
    return parseMoney(value);
  } catch {
    return null;
  }
}

let lineKey = 0;
const newLine = (partial: Partial<Line> = {}): Line => ({
  key: ++lineKey,
  amount: "",
  categoryId: "",
  projectId: "",
  projectCategoryId: "",
  note: null,
  ...partial,
});

export interface TransactionFormProps {
  /** Transaction à modifier ; absente = création. */
  transaction?: TransactionItem | null;
  accounts: readonly Account[];
  categories: readonly Category[];
  projects: readonly Project[];
  /** Valeurs initiales en création (ex. projet et dépense prévue pré-sélectionnés). */
  defaults?: { projectId?: string; projectCategoryId?: string; amount?: string; label?: string };
  onDone: () => void;
}

/**
 * Formulaire de transaction. En modification, garde la version chargée (`updatedAt`) : si la
 * transaction a été modifiée ailleurs entre-temps, l'API refuse (CONFLICT) et l'utilisateur peut
 * recharger la version à jour, qui remplace alors sa saisie (le formulaire est remonté).
 */
export function TransactionForm(props: TransactionFormProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState(props.transaction ?? null);
  const [version, setVersion] = useState(0);

  async function reload() {
    if (!current) return;
    await queryClient.invalidateQueries({ queryKey: trpc.transaction.list.pathKey() });
    const fresh = await queryClient.fetchQuery(
      trpc.transaction.get.queryOptions({ id: current.id }, { staleTime: 0 }),
    );
    setCurrent(fresh);
    setVersion((v) => v + 1);
  }

  return (
    <TransactionFormFields
      key={version}
      {...props}
      transaction={current}
      reloaded={version > 0}
      onReload={reload}
    />
  );
}

function TransactionFormFields({
  transaction,
  accounts,
  categories,
  projects,
  defaults,
  onDone,
  reloaded,
  onReload,
}: TransactionFormProps & { reloaded: boolean; onReload: () => Promise<void> }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const editing = !!transaction;
  const initialSplits = transaction?.splits ?? [];
  const single = initialSplits.length <= 1 ? initialSplits[0] : undefined;

  const [type, setType] = useState<TxType>(
    transaction && transaction.type !== "transfer" && transaction.type !== "adjustment"
      ? transaction.type
      : "expense",
  );
  const [amount, setAmount] = useState(
    transaction ? moneyInputValue(abs(transaction.amount)) : (defaults?.amount ?? ""),
  );
  const [date, setDate] = useState(transaction?.date ?? todayIso());
  const [label, setLabel] = useState(transaction?.label ?? defaults?.label ?? "");
  const [accountId, setAccountId] = useState(
    transaction?.accountId ?? accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "",
  );
  const [categoryId, setCategoryId] = useState(single?.categoryId ?? "");
  const [projectId, setProjectId] = useState(single?.projectId ?? defaults?.projectId ?? "");
  const [projectCategoryId, setProjectCategoryId] = useState(
    single?.projectCategoryId ?? defaults?.projectCategoryId ?? "",
  );
  const [note, setNote] = useState(transaction?.note ?? "");
  const [splitMode, setSplitMode] = useState(initialSplits.length > 1);
  const [lines, setLines] = useState<Line[]>(() =>
    initialSplits.length > 1
      ? initialSplits.map((s) =>
          newLine({
            amount: moneyInputValue(abs(s.amount)),
            categoryId: s.categoryId ?? "",
            projectId: s.projectId ?? "",
            projectCategoryId: s.projectCategoryId ?? "",
            note: s.note ?? null,
          }),
        )
      : [newLine(), newLine()],
  );
  const [paymentMethodId, setPaymentMethodId] = useState(transaction?.paymentMethodId ?? "");
  const [refundOfId, setRefundOfId] = useState(transaction?.refundOfId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>(null);

  const kind = type === "income" ? "income" : "expense";
  const catOptions = useMemo(
    () => [{ value: "", label: "Sans catégorie" }, ...categoryOptions(categories, kind)],
    [categories, kind],
  );
  const projectOptions = [
    { value: "", label: "Aucun projet ni enveloppe" },
    ...projects.map((p) => ({ value: p.id, label: projectLabel(p) })),
  ];

  const paymentMethods = useQuery(trpc.paymentMethod.list.queryOptions());
  const accountMethods = (paymentMethods.data ?? []).filter((m) => m.accountId === accountId);
  const refundCandidates = useQuery(
    trpc.transaction.list.queryOptions(
      { types: ["expense"], accountId, limit: 50 },
      { enabled: type === "refund" && !!accountId },
    ),
  );
  const refundOptions = [
    { value: "", label: "Aucune (facultatif)" },
    ...(refundCandidates.data?.items ?? []).map((t) => ({
      value: t.id,
      label: `${formatDate(t.date)} · ${t.label} · ${money(abs(t.amount))}`,
    })),
  ];
  // En modification, la dépense d'origine peut être hors des 50 plus récentes : on la garde.
  if (refundOfId && !refundOptions.some((o) => o.value === refundOfId)) {
    refundOptions.push({ value: refundOfId, label: "Dépense d'origine actuelle" });
  }

  const projectDetail = useQuery(
    trpc.project.get.queryOptions({ id: projectId }, { enabled: !!projectId && !splitMode }),
  );

  // Reste à ventiler : montant total − Σ lignes (centimes, via @krab/domain).
  const total = tryParse(amount);
  const parts = lines.map((l) => tryParse(l.amount));
  const remaining =
    total !== null && parts.every((p) => p !== null) ? total - sum(parts as bigint[]) : null;

  const done = async (message: string) => {
    await invalidate();
    toast({ message, tone: "success" });
    onDone();
  };
  const create = useMutation(
    trpc.transaction.create.mutationOptions({ onSuccess: () => done("Transaction ajoutée") }),
  );
  const update = useMutation(
    trpc.transaction.update.mutationOptions({ onSuccess: () => done("Transaction modifiée") }),
  );
  const mutation = editing ? update : create;
  const conflict = editing && errorCode(update.error) === "CONFLICT";

  async function reload() {
    setReloading(true);
    setReloadError(null);
    try {
      await onReload(); // remonte le formulaire avec la version à jour
    } catch (e) {
      setReloadError(e);
      setReloading(false);
    }
  }

  function changeType(next: TxType) {
    setType(next);
    const nextKind = next === "income" ? "income" : "expense";
    const matches = (id: string) => !id || categories.find((c) => c.id === id)?.kind === nextKind;
    if (!matches(categoryId)) setCategoryId("");
    setLines((ls) => ls.map((l) => (matches(l.categoryId) ? l : { ...l, categoryId: "" })));
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (splitMode && remaining !== null && remaining !== 0n) {
      setErrors({
        splits: `La somme des ventilations doit égaler le montant (reste ${money(remaining)}).`,
      });
      return;
    }
    const base = {
      type,
      accountId,
      amount,
      date,
      label,
      note: note.trim() || null,
      categoryId: splitMode ? null : categoryId || null,
      projectId: splitMode ? null : projectId || null,
      projectCategoryId: splitMode || !projectId ? null : projectCategoryId || null,
      splits: splitMode
        ? lines.map((l) => ({
            amount: l.amount,
            categoryId: l.categoryId || null,
            projectId: l.projectId || null,
            projectCategoryId: l.projectId ? l.projectCategoryId || null : null,
            note: l.note,
          }))
        : undefined,
      // En modification, on conserve les attributs non éditables ici.
      status: transaction?.status ?? "cleared",
      isExceptional: transaction?.isExceptional ?? false,
      payee: transaction?.payee ?? null,
      paymentMethodId: paymentMethodId || null,
      refundOfId: type === "refund" ? refundOfId || null : null,
    };
    if (editing) {
      const parsed = transactionUpdateInput.safeParse({
        ...base,
        id: transaction.id,
        // Version lue : refus (CONFLICT) si la transaction a changé ailleurs depuis.
        expectedUpdatedAt: transaction.updatedAt,
      });
      if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
      setErrors({});
      update.mutate(parsed.data);
    } else {
      const parsed = transactionCreateInput.safeParse(base);
      if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
      setErrors({});
      create.mutate(parsed.data);
    }
  }

  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {reloaded ? (
        <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm" role="status">
          Version à jour chargée. Refais tes modifications puis enregistre.
        </p>
      ) : null}
      <SegmentedControl label="Type" value={type} onChange={changeType} options={TYPE_OPTIONS} />
      {type === "refund" ? (
        <p className="-mt-2 text-xs text-fg-muted">
          Un remboursement réduit la dépense de sa catégorie ; ce n&apos;est pas un revenu.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Montant (€)"
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={errors.amount}
          required
          data-autofocus={editing ? undefined : true}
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
        placeholder="Ex. Courses Carrefour"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        error={errors.label}
        hint={NO_BANK_DATA_HINT}
        required
      />
      <SelectField
        label="Compte"
        value={accountId}
        onChange={(e) => {
          setAccountId(e.target.value);
          // Moyen de paiement et dépense d'origine dépendent du compte.
          setPaymentMethodId("");
          setRefundOfId("");
        }}
        error={errors.accountId ? "Choisis un compte" : undefined}
        options={
          accounts.length
            ? accounts.map((a) => ({ value: a.id, label: a.name }))
            : [{ value: "", label: "Aucun compte : crée-en un d'abord" }]
        }
      />

      <SelectField
        label="Moyen de paiement (facultatif)"
        value={paymentMethodId}
        onChange={(e) => setPaymentMethodId(e.target.value)}
        error={errors.paymentMethodId}
        disabled={!accountMethods.length && !paymentMethodId}
        options={[
          {
            value: "",
            label: accountMethods.length ? "Non précisé" : "Aucun moyen de paiement pour ce compte",
          },
          ...accountMethods.map((m) => ({
            value: m.id,
            label: m.last4 ? `${m.name} •••• ${m.last4}` : m.name,
          })),
          ...(paymentMethodId && !accountMethods.some((m) => m.id === paymentMethodId)
            ? [{ value: paymentMethodId, label: "Moyen de paiement actuel" }]
            : []),
        ]}
      />
      {type === "refund" ? (
        <SelectField
          label="Dépense d'origine (facultatif)"
          value={refundOfId}
          onChange={(e) => setRefundOfId(e.target.value)}
          error={errors.refundOfId}
          disabled={!accountId}
          options={refundOptions}
        />
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
        <p className="text-sm font-medium">{splitMode ? "Ventilation" : "Affectation"}</p>
        <Button
          type="button"
          variant="ghost"
          className="h-8 px-2.5 text-xs"
          aria-pressed={splitMode}
          onClick={() => {
            setSplitMode((v) => !v);
            setErrors({});
          }}
        >
          <Split className="size-3.5" aria-hidden />
          {splitMode ? "Affectation simple" : "Ventiler"}
        </Button>
      </div>

      {splitMode ? (
        <div className="flex flex-col gap-3">
          {lines.map((l, i) => (
            <fieldset
              key={l.key}
              className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[7rem_1fr_auto]"
            >
              <legend className="sr-only">Ligne {i + 1}</legend>
              <TextField
                label="Montant"
                inputMode="decimal"
                placeholder="0,00"
                value={l.amount}
                onChange={(e) => setLine(l.key, { amount: e.target.value })}
                error={errors[`splits.${i}.amount`]}
              />
              <SelectField
                label="Catégorie"
                value={l.categoryId}
                onChange={(e) => setLine(l.key, { categoryId: e.target.value })}
                options={catOptions}
              />
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2.5"
                  disabled={lines.length <= 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  aria-label={`Supprimer la ligne ${i + 1}`}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
              <SelectField
                label="Projet ou enveloppe"
                className="sm:col-span-2"
                value={l.projectId}
                onChange={(e) =>
                  setLine(l.key, { projectId: e.target.value, projectCategoryId: "" })
                }
                options={projectOptions}
              />
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="secondary"
              className="h-9"
              disabled={lines.length >= 20}
              onClick={() =>
                setLines((ls) => [
                  ...ls,
                  newLine({
                    amount: remaining !== null && remaining > 0n ? moneyInputValue(remaining) : "",
                  }),
                ])
              }
            >
              <Plus className="size-4" aria-hidden /> Ajouter une ligne
            </Button>
            <p
              className={cn(
                "text-sm font-medium tabular-nums",
                remaining === 0n ? "text-income" : "text-warning",
              )}
              aria-live="polite"
            >
              {remaining === null
                ? "Montant invalide"
                : remaining === 0n
                  ? "Ventilation complète"
                  : `Reste à ventiler : ${money(remaining)}`}
            </p>
          </div>
          {errors.splits ? (
            <p className="text-sm text-danger" role="alert">
              {errors.splits}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Catégorie"
            className="sm:col-span-2"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={catOptions}
          />
          <SelectField
            label="Projet ou enveloppe (facultatif)"
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setProjectCategoryId("");
            }}
            options={projectOptions}
          />
          <SelectField
            label="Dépense prévue"
            value={projectCategoryId}
            disabled={!projectId || !projectDetail.data?.expenses.length}
            onChange={(e) => setProjectCategoryId(e.target.value)}
            options={[
              { value: "", label: "Aucune" },
              ...(projectDetail.data?.expenses ?? []).map((c) => ({
                value: c.id,
                label: c.name,
              })),
            ]}
          />
        </div>
      )}

      <TextAreaField
        label="Commentaire"
        placeholder="Facultatif"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={errors.note}
        hint={NO_BANK_DATA_HINT}
      />

      {conflict ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm"
        >
          <p className="font-medium">Cette transaction a été modifiée ailleurs.</p>
          <p className="text-fg-muted">
            Ta saisie n&apos;a pas été enregistrée. Recharge la version à jour pour continuer : tes
            modifications non enregistrées seront remplacées par celle-ci.
          </p>
          {reloadError ? (
            <p className="text-danger">
              {errorCode(reloadError) === "NOT_FOUND"
                ? "Cette transaction a été supprimée entre-temps."
                : errorMessage(reloadError, "Impossible de recharger la transaction.")}
            </p>
          ) : null}
          {errorCode(reloadError) === "NOT_FOUND" ? null : (
            <Button
              type="button"
              variant="secondary"
              className="h-9"
              loading={reloading}
              onClick={reload}
            >
              <RefreshCw className="size-4" aria-hidden /> Recharger la transaction
            </Button>
          )}
        </div>
      ) : mutation.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(mutation.error, "Impossible d'enregistrer la transaction.")}
        </p>
      ) : null}
      <div className="sticky bottom-0 -mx-5 -mb-5 flex justify-end gap-2 border-t border-border bg-surface px-5 py-4">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!accounts.length}>
          {editing ? "Enregistrer" : "Ajouter"}
        </Button>
      </div>
    </form>
  );
}
