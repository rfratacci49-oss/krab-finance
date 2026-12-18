"use client";

import { useTRPC } from "@krab/api-client";
import {
  RECURRENCE_WEEKDAYS,
  type RecurrenceRule,
  type Weekday,
  describeRule,
  nextOccurrence,
} from "@krab/domain";
import {
  Button,
  CheckboxField,
  SegmentedControl,
  SelectField,
  TextField,
  cn,
  useToast,
} from "@krab/ui-web";
import {
  WEEKDAY_LABELS,
  recurringRuleCreateInput,
  recurringRuleUpdateInput,
} from "@krab/validation";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import { categoryOptions } from "@/lib/categories";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { formatDay, moneyInputValue, todayIso } from "@/lib/format";
import { NO_BANK_DATA_HINT } from "@/lib/hints";
import type { Account, Category, RecurringRule } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

type Kind = "expense" | "income" | "transfer";
type Freq = RecurrenceRule["freq"];

const KIND_OPTIONS: { value: Kind; label: string; activeClassName: string }[] = [
  { value: "expense", label: "Dépense", activeClassName: "text-expense" },
  { value: "income", label: "Revenu", activeClassName: "text-income" },
  { value: "transfer", label: "Transfert", activeClassName: "text-transfer" },
];

const FREQ_OPTIONS: { value: Freq; label: string }[] = [
  { value: "WEEKLY", label: "Chaque semaine" },
  { value: "MONTHLY", label: "Chaque mois" },
  { value: "YEARLY", label: "Chaque année" },
];
const INTERVAL_UNIT: Record<Freq, string> = {
  WEEKLY: "semaine(s)",
  MONTHLY: "mois",
  YEARLY: "an(s)",
};

const MONTH_DAY_OPTIONS = [
  ...Array.from({ length: 31 }, (_, i) => ({
    value: String(i + 1),
    label: i === 0 ? "Le 1er" : `Le ${i + 1}`,
  })),
  { value: "-1", label: "Le dernier jour du mois" },
];

/** Jour de la semaine (MO…SU) d'une date AAAA-MM-JJ. */
function weekdayOf(iso: string): Weekday {
  const [y, m, d] = iso.split("-").map(Number);
  const js = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0 = dimanche
  return RECURRENCE_WEEKDAYS[(js + 6) % 7]!;
}

const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/**
 * Création ou modification d'une transaction récurrente (dépense, revenu ou transfert).
 * La modification remplace la règle : seules les échéances à venir non modifiées sont régénérées.
 */
export function RecurringForm({
  rule,
  accounts,
  categories,
  onDone,
}: {
  /** Règle à modifier ; absente = création. */
  rule?: RecurringRule | null;
  accounts: readonly Account[];
  categories: readonly Category[];
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const tpl = rule?.template ?? null;
  const today = todayIso();
  const defaultAccount = accounts.find((a) => a.isDefault)?.id ?? accounts[0]?.id ?? "";

  const [kind, setKind] = useState<Kind>(tpl?.type ?? "expense");
  const [amount, setAmount] = useState(tpl ? moneyInputValue(tpl.amount) : "");
  const [label, setLabel] = useState(tpl?.label ?? "");
  const [accountId, setAccountId] = useState(
    tpl && tpl.type !== "transfer" ? tpl.accountId : defaultAccount,
  );
  const [categoryId, setCategoryId] = useState(
    tpl && tpl.type !== "transfer"
      ? (tpl.categoryId ?? (tpl.splits?.length === 1 ? tpl.splits[0]!.categoryId : null) ?? "")
      : "",
  );
  const [fromAccountId, setFrom] = useState(
    tpl?.type === "transfer" ? tpl.fromAccountId : defaultAccount,
  );
  const [toAccountId, setTo] = useState(
    tpl?.type === "transfer"
      ? tpl.toAccountId
      : (accounts.find((a) => a.id !== defaultAccount && a.type !== "checking")?.id ??
          accounts.find((a) => a.id !== defaultAccount)?.id ??
          ""),
  );
  const [startDate, setStartDate] = useState(rule?.startDate ?? today);
  const [endDate, setEndDate] = useState(rule?.endDate ?? "");
  const [freq, setFreq] = useState<Freq>(rule?.rule?.freq ?? "MONTHLY");
  const [interval, setIntervalText] = useState(String(rule?.rule?.interval ?? 1));
  const [monthDay, setMonthDay] = useState(
    String(rule?.rule?.byMonthDay ?? Number((rule?.startDate ?? today).slice(8, 10))),
  );
  const [weekdays, setWeekdays] = useState<Weekday[]>(
    rule?.rule?.byDay ?? [weekdayOf(rule?.startDate ?? today)],
  );
  const [autoPost, setAutoPost] = useState(rule?.autoPost ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const ruleValue = useMemo((): RecurrenceRule => {
    const n = Number(interval);
    const base: RecurrenceRule = {
      freq,
      interval: Number.isInteger(n) && n >= 1 ? n : 1,
    };
    if (freq === "MONTHLY") base.byMonthDay = Number(monthDay);
    if (freq === "WEEKLY" && weekdays.length) base.byDay = weekdays;
    return base;
  }, [freq, interval, monthDay, weekdays]);

  /** Aperçu lisible et prochaine échéance (calculés par @krab/domain, rien en local). */
  const preview = useMemo(() => {
    if (!isIsoDate(startDate)) return null;
    try {
      const description = describeRule(ruleValue, startDate);
      const next = nextOccurrence(ruleValue, startDate, startDate > today ? startDate : today);
      const ended = !!endDate && isIsoDate(endDate) && next > endDate;
      return { description, next: ended ? null : next };
    } catch {
      return null;
    }
  }, [ruleValue, startDate, endDate, today]);

  const onSuccess = async () => {
    await invalidate();
    toast({
      message: rule ? "Récurrence modifiée" : "Récurrence créée",
      tone: "success",
    });
    onDone();
  };
  const create = useMutation(trpc.recurring.create.mutationOptions({ onSuccess }));
  const update = useMutation(trpc.recurring.update.mutationOptions({ onSuccess }));
  const mutation = rule ? update : create;

  const accountOptions = accounts.map((a) => ({ value: a.id, label: a.name }));
  const catOptions = [
    { value: "", label: "Sans catégorie" },
    ...(kind === "transfer" ? [] : categoryOptions(categories, kind)),
  ];

  function buildTemplate() {
    if (kind === "transfer") {
      return {
        type: "transfer" as const,
        fromAccountId,
        toAccountId,
        amount,
        label: label.trim() || "Virement interne",
        note: tpl?.type === "transfer" ? (tpl.note ?? null) : null,
      };
    }
    // Les champs non éditables ici (bénéficiaire, projet, moyen de paiement, note) sont conservés.
    const kept = tpl && tpl.type !== "transfer" ? tpl : null;
    const keepSplits =
      !!kept?.splits &&
      kept.splits.length > 1 &&
      moneyInputValue(kept.amount) === amount.trim() &&
      kept.type === kind;
    return {
      type: kind,
      accountId,
      amount,
      label: label.trim(),
      payee: kept?.payee ?? null,
      paymentMethodId: kept?.paymentMethodId ?? null,
      note: kept?.note ?? null,
      ...(keepSplits
        ? { splits: kept.splits }
        : {
            categoryId: categoryId || null,
            projectId: kept?.projectId ?? null,
            projectCategoryId: kept?.projectCategoryId ?? null,
          }),
    };
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (freq === "WEEKLY" && weekdays.length === 0) {
      setErrors({ "rule.byDay": "Choisis au moins un jour" });
      return;
    }
    const n = Number(interval);
    const input = {
      rule: { ...ruleValue, interval: Number.isInteger(n) ? n : NaN },
      startDate,
      endDate: endDate || null,
      autoPost,
      template: buildTemplate(),
    };
    if (rule) {
      const parsed = recurringRuleUpdateInput.safeParse({ ...input, id: rule.id });
      if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
      setErrors({});
      update.mutate(parsed.data);
    } else {
      const parsed = recurringRuleCreateInput.safeParse(input);
      if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
      setErrors({});
      create.mutate(parsed.data);
    }
  }

  const hasSplits = !!tpl && tpl.type !== "transfer" && (tpl.splits?.length ?? 0) > 1;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <SegmentedControl label="Type" value={kind} onChange={setKind} options={KIND_OPTIONS} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Montant (€)"
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={errors["template.amount"]}
          data-autofocus
          required
        />
        <TextField
          label="Libellé"
          placeholder={kind === "transfer" ? "Virement interne" : "Loyer, abonnement…"}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          error={errors["template.label"]}
          hint={NO_BANK_DATA_HINT}
          required={kind !== "transfer"}
        />
      </div>

      {kind === "transfer" ? (
        accounts.length < 2 ? (
          <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-fg-muted" role="status">
            Il faut au moins deux comptes pour un transfert. Ajoute un livret depuis la page
            Comptes.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Depuis"
              value={fromAccountId}
              onChange={(e) => setFrom(e.target.value)}
              options={accountOptions}
              error={errors["template.fromAccountId"]}
            />
            <SelectField
              label="Vers"
              value={toAccountId}
              onChange={(e) => setTo(e.target.value)}
              options={accountOptions}
              error={errors["template.toAccountId"]}
            />
          </div>
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Compte"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            options={accountOptions}
            error={errors["template.accountId"]}
          />
          {hasSplits && moneyInputValue(tpl.amount) === amount.trim() && tpl.type === kind ? (
            <p className="self-end pb-2 text-sm text-fg-muted">
              Ventilation conservée ({tpl.splits!.length} catégories).
            </p>
          ) : (
            <SelectField
              label="Catégorie"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              options={catOptions}
              error={errors["template.categoryId"]}
            />
          )}
        </div>
      )}

      <fieldset className="flex flex-col gap-4 rounded-xl border border-border p-4">
        <legend className="px-1 text-sm font-medium">Fréquence</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Répétition"
            value={freq}
            onChange={(e) => setFreq(e.target.value as Freq)}
            options={FREQ_OPTIONS}
          />
          <TextField
            label={`Intervalle (en ${INTERVAL_UNIT[freq]})`}
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            value={interval}
            onChange={(e) => setIntervalText(e.target.value)}
            error={errors["rule.interval"]}
            hint={
              freq === "MONTHLY" ? "1 = chaque mois, 2 = un mois sur deux" : "1 = chaque période"
            }
          />
        </div>
        {freq === "MONTHLY" ? (
          <SelectField
            label="Jour du mois"
            value={monthDay}
            onChange={(e) => setMonthDay(e.target.value)}
            options={MONTH_DAY_OPTIONS}
            error={errors["rule.byMonthDay"]}
          />
        ) : null}
        {freq === "WEEKLY" ? (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Jours de la semaine</legend>
            <div className="flex flex-wrap gap-1.5">
              {RECURRENCE_WEEKDAYS.map((d) => {
                const checked = weekdays.includes(d);
                return (
                  <label
                    key={d}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-3 text-sm font-medium transition md:min-h-9",
                      "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary",
                      checked
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-fg-muted hover:text-fg",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() =>
                        setWeekdays((w) => (checked ? w.filter((x) => x !== d) : [...w, d]))
                      }
                    />
                    {WEEKDAY_LABELS[d]}
                  </label>
                );
              })}
            </div>
            {errors["rule.byDay"] ? (
              <p className="mt-1.5 text-xs text-danger" role="alert">
                {errors["rule.byDay"]}
              </p>
            ) : null}
          </fieldset>
        ) : null}
        {freq === "YEARLY" ? (
          <p className="text-sm text-fg-muted">Chaque année au même jour que la date de début.</p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Date de début"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            error={errors.startDate}
            required
          />
          <TextField
            label="Date de fin"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            error={errors.endDate}
            hint="Facultative"
          />
        </div>
        {preview ? (
          <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm" role="status">
            <span className="font-medium">{preview.description}</span>
            <br />
            <span className="text-fg-muted">
              {preview.next
                ? `Prochaine échéance : ${formatDay(preview.next)}`
                : "Aucune échéance avant la date de fin"}
            </span>
          </p>
        ) : null}
      </fieldset>

      <CheckboxField
        label="Valider automatiquement à la date"
        hint="Sinon, chaque échéance t'est proposée dans « Échéances du mois » et tu la valides toi-même."
        checked={autoPost}
        onChange={(e) => setAutoPost(e.target.checked)}
      />

      {mutation.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(mutation.error, "Impossible d'enregistrer la récurrence.")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button
          type="submit"
          loading={mutation.isPending}
          disabled={kind === "transfer" && accounts.length < 2}
        >
          {rule ? "Enregistrer" : "Créer la récurrence"}
        </Button>
      </div>
    </form>
  );
}
