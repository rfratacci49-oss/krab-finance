"use client";

import { useTRPC } from "@krab/api-client";
import { abs } from "@krab/domain";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Skeleton,
  TextField,
  cn,
  useToast,
} from "@krab/ui-web";
import { recurringConfirmInput } from "@krab/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, CalendarClock, CheckCheck, Repeat } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { formatDate, money, moneyInputValue, signedMoney, todayIso } from "@/lib/format";
import type { UpcomingItem } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";
import { QueryError } from "./query-error";

const amountTone: Record<string, string> = {
  expense: "text-expense",
  income: "text-income",
  transfer: "text-transfer",
};

/**
 * Bloc « Échéances du mois » : échéances des transactions récurrentes (prévues, en retard,
 * validées) avec « Valider » (montant et date ajustables), « Ignorer » et « Tout valider jusqu'à
 * aujourd'hui ». Une échéance prévue ne compte ni dans le solde réel ni dans le budget (R6).
 *
 * `summary` : version compacte du tableau de bord (échéances encore à valider, `limit` au plus).
 */
export function UpcomingOccurrences({
  month,
  summary = false,
  limit = 4,
  className,
}: {
  month: string;
  summary?: boolean;
  limit?: number;
  className?: string;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const titleId = useId();
  const upcoming = useQuery(trpc.recurring.upcoming.queryOptions({ month }));
  const [confirming, setConfirming] = useState<UpcomingItem | null>(null);
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);

  const restore = useMutation(
    trpc.transaction.restore.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Échéance rétablie", tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const skip = useMutation(
    trpc.recurring.skip.mutationOptions({
      onSuccess: async (_res, input) => {
        await invalidate();
        toast({
          message: "Échéance ignorée",
          duration: 10_000,
          action: {
            label: "Annuler",
            onClick: () => restore.mutate({ id: input.transactionId }),
          },
        });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const confirmAll = useMutation(
    trpc.recurring.confirmAll.mutationOptions({
      onSuccess: async (res) => {
        setConfirmAllOpen(false);
        await invalidate();
        toast({
          message:
            res.count === 0
              ? "Aucune échéance à valider"
              : `${res.count} ${res.count > 1 ? "échéances validées" : "échéance validée"}`,
          tone: "success",
        });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  const today = todayIso();
  const data = upcoming.data;
  const planned = data?.items.filter((i) => i.status === "planned") ?? [];
  const due = planned.filter((i) => i.date <= today);
  const visible = summary ? planned.slice(0, limit) : (data?.items ?? []);

  return (
    <section aria-labelledby={titleId} className={cn("min-w-0", className)}>
      <Card className="flex h-full flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id={titleId} className={cn("font-semibold", summary ? "text-sm" : "text-base")}>
              Échéances du mois
            </h2>
            {data && !summary ? (
              <p className="text-xs text-fg-muted">
                {data.totals.plannedCount} à valider · {data.totals.confirmedCount}{" "}
                {data.totals.confirmedCount > 1 ? "validées" : "validée"} · les échéances prévues ne
                comptent ni dans le solde ni dans le budget tant qu&apos;elles ne sont pas validées.
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {due.length > 0 ? (
              <Button
                variant="secondary"
                className={cn(summary && "h-8 px-3 text-xs")}
                onClick={() => setConfirmAllOpen(true)}
              >
                <CheckCheck className="size-4" aria-hidden /> Tout valider jusqu&apos;à
                aujourd&apos;hui
              </Button>
            ) : null}
            <Link
              href={summary ? `/budgets?month=${month}` : "/recurrences"}
              className="text-xs font-medium text-primary hover:underline"
            >
              {summary ? "Voir les échéances" : "Gérer les récurrences"}
            </Link>
          </div>
        </div>

        {upcoming.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : upcoming.error ? (
          <QueryError
            error={upcoming.error}
            what="les échéances"
            onRetry={() => upcoming.refetch()}
          />
        ) : visible.length === 0 ? (
          <p className="py-4 text-center text-sm text-fg-muted">
            {summary && data!.items.length > 0
              ? "Toutes les échéances du mois sont validées."
              : "Aucune échéance ce mois-ci. "}
            {!summary || data!.items.length === 0 ? (
              <Link href="/recurrences" className="font-medium text-primary hover:underline">
                Ajouter une récurrence
              </Link>
            ) : null}
          </p>
        ) : (
          <ul
            className="-mx-2 flex flex-col divide-y divide-border"
            aria-label={summary ? "Échéances à valider" : "Échéances"}
          >
            {visible.map((item) => (
              <OccurrenceRow
                key={item.transactionId}
                item={item}
                compact={summary}
                busy={skip.isPending && skip.variables?.transactionId === item.transactionId}
                onConfirm={() => setConfirming(item)}
                onSkip={() => skip.mutate({ transactionId: item.transactionId })}
              />
            ))}
          </ul>
        )}

        {summary && planned.length > visible.length ? (
          <p className="text-xs text-fg-muted">
            Et {planned.length - visible.length} autre
            {planned.length - visible.length > 1 ? "s" : ""} à venir.
          </p>
        ) : null}
        {!summary && data && data.totals.plannedCount > 0 ? (
          <dl className="grid grid-cols-3 gap-3 border-t border-border pt-3 text-sm">
            <div>
              <dt className="text-xs text-fg-muted">Revenus prévus</dt>
              <dd className="font-medium text-income tabular-nums">
                {money(data.totals.plannedIncome)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Dépenses prévues</dt>
              <dd className="font-medium text-expense tabular-nums">
                {money(data.totals.plannedExpense)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">Transferts prévus</dt>
              <dd className="font-medium text-transfer tabular-nums">
                {money(data.totals.plannedTransfers)}
              </dd>
            </div>
          </dl>
        ) : null}
      </Card>

      {confirming ? (
        <ConfirmOccurrenceDialog item={confirming} onClose={() => setConfirming(null)} />
      ) : null}
      <ConfirmDialog
        open={confirmAllOpen}
        tone="primary"
        title="Tout valider jusqu'à aujourd'hui ?"
        description={`${due.length} ${due.length > 1 ? "échéances prévues seront validées" : "échéance prévue sera validée"} au montant prévu. Les soldes et le budget seront mis à jour.`}
        confirmLabel="Tout valider"
        loading={confirmAll.isPending}
        onConfirm={() => confirmAll.mutate({ month, upToDate: today })}
        onClose={() => setConfirmAllOpen(false)}
      />
    </section>
  );
}

function OccurrenceRow({
  item,
  compact,
  busy,
  onConfirm,
  onSkip,
}: {
  item: UpcomingItem;
  compact: boolean;
  busy: boolean;
  onConfirm: () => void;
  onSkip: () => void;
}) {
  const isTransfer = item.type === "transfer";
  const planned = item.status === "planned";
  const where = isTransfer
    ? `${item.accountName} → ${item.counterpartAccountName ?? "Compte"}`
    : item.accountName;
  return (
    <li className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-2.5 sm:flex-nowrap")}>
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full border text-fg-muted",
          planned ? "border-dashed border-fg-muted/60" : "border-income/40 text-income",
        )}
        aria-hidden
      >
        {isTransfer ? (
          <ArrowRightLeft className="size-3.5" />
        ) : planned ? (
          <CalendarClock className="size-3.5" />
        ) : (
          <Repeat className="size-3.5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{item.label}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span>{formatDate(item.date)}</span>
          <span aria-hidden>·</span>
          <span className="truncate">{where}</span>
          {item.overdue ? (
            <Badge tone="warning">En retard</Badge>
          ) : planned ? (
            <Badge>Prévue</Badge>
          ) : (
            <Badge tone="income">Validée</Badge>
          )}
        </div>
      </div>
      <p
        className={cn(
          "shrink-0 text-right text-sm font-semibold tabular-nums",
          amountTone[item.type] ?? "text-fg",
          planned && "italic",
        )}
      >
        {isTransfer ? money(abs(item.amount)) : signedMoney(item.amount)}
      </p>
      {planned ? (
        <div className="flex basis-full justify-end gap-1 sm:basis-auto">
          <Button
            variant="secondary"
            className={cn("h-11 px-3 md:h-8", compact && "text-xs")}
            onClick={onConfirm}
            aria-label={`Valider ${item.label}`}
          >
            Valider
          </Button>
          <Button
            variant="ghost"
            className={cn("h-11 px-3 md:h-8", compact && "text-xs")}
            onClick={onSkip}
            loading={busy}
            aria-label={`Ignorer ${item.label}`}
          >
            Ignorer
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** Validation d'une échéance : montant et date réels, pré-remplis avec les valeurs prévues. */
function ConfirmOccurrenceDialog({ item, onClose }: { item: UpcomingItem; onClose: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const planned = abs(item.amount);
  const [amount, setAmount] = useState(moneyInputValue(planned));
  const [date, setDate] = useState(item.date);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const confirm = useMutation(
    trpc.recurring.confirm.mutationOptions({
      onSuccess: async (res) => {
        onClose();
        await invalidate();
        toast({
          message: `« ${item.label} » validée : ${item.type === "transfer" ? money(abs(res.amount)) : signedMoney(res.amount)}`,
          tone: "success",
        });
      },
    }),
  );

  function submit() {
    const parsed = recurringConfirmInput.safeParse({
      transactionId: item.transactionId,
      amount,
      date,
    });
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    const { amount: actual, date: actualDate } = parsed.data;
    confirm.mutate({
      transactionId: item.transactionId,
      ...(actual !== undefined && actual !== planned ? { amount: actual } : {}),
      ...(actualDate && actualDate !== item.date ? { date: actualDate } : {}),
    });
  }

  return (
    <ConfirmDialog
      open
      tone="primary"
      title={`Valider « ${item.label} » ?`}
      description={`Prévu : ${money(planned)} le ${formatDate(item.date)}. Ajuste le montant ou la date si besoin : le solde du compte et le budget seront mis à jour.`}
      confirmLabel="Valider"
      loading={confirm.isPending}
      onConfirm={submit}
      onClose={onClose}
    >
      <div
        className="grid gap-3 sm:grid-cols-2"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <TextField
          label="Montant réel (€)"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={errors.amount}
          autoFocus
        />
        <TextField
          label="Date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={errors.date}
        />
        {confirm.error ? (
          <p className="text-sm text-danger sm:col-span-2" role="alert">
            {errorMessage(confirm.error, "Impossible de valider l'échéance.")}
          </p>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
