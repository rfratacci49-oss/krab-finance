"use client";

import { useTRPC } from "@krab/api-client";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, accountCreateInput } from "@krab/validation";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  SelectField,
  Sheet,
  Skeleton,
  TextField,
} from "@krab/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowRightLeft, Plus, Scale } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { AdjustBalanceForm } from "@/components/adjust-balance-form";
import { QueryError } from "@/components/query-error";
import { FormReferences } from "@/components/form-references";
import { TransferForm } from "@/components/transfer-form";
import { currentMonth, formatMonth, money, todayIso as today } from "@/lib/format";
import { NO_BANK_DATA_HINT } from "@/lib/hints";
import type { Account } from "@/lib/types";
import { PageHeader } from "../page-header";

export function AccountsView() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const accounts = useQuery(trpc.account.list.queryOptions());
  const month = currentMonth();
  const forecast = useQuery(trpc.account.forecast.queryOptions({ month }));
  const forecastOf = (id: string) => forecast.data?.accounts.find((f) => f.accountId === id);
  const hasPlanned = forecast.data?.accounts.some((f) => f.plannedTotal !== 0n) ?? false;
  const [formOpen, setFormOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [adjusting, setAdjusting] = useState<Account | null>(null);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<Account | null>(null);

  // Liste, patrimoine et solde prévisionnel (account.forecast).
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.account.pathKey() });

  const create = useMutation(
    trpc.account.create.mutationOptions({
      onSuccess: async () => {
        setFormOpen(false);
        await invalidate();
      },
    }),
  );
  const archive = useMutation(
    trpc.account.archive.mutationOptions({
      onSuccess: async () => {
        setArchiving(null);
        await invalidate();
      },
    }),
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = accountCreateInput.safeParse({
      ...form,
      initialBalance: form.initialBalance || "0",
      color: form.color || null,
      note: form.note || null,
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader
        title="Comptes"
        description="Comptes courants, livrets, épargne et autres supports."
        action={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() => setTransferFrom("")}
              disabled={(accounts.data?.length ?? 0) < 2}
            >
              <ArrowRightLeft className="size-4" aria-hidden /> Transférer
            </Button>
            <Button onClick={() => setFormOpen((v) => !v)} aria-expanded={formOpen}>
              <Plus className="size-4" aria-hidden /> Nouveau compte
            </Button>
          </div>
        }
      />

      {formOpen ? (
        <Card className="mb-6">
          <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <TextField
              label="Nom du compte"
              name="name"
              placeholder="Compte courant"
              error={errors.name}
              hint={NO_BANK_DATA_HINT}
              required
            />
            <SelectField
              label="Type"
              name="type"
              defaultValue="checking"
              options={ACCOUNT_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE_LABELS[t] }))}
            />
            <TextField
              label="Solde initial (€)"
              name="initialBalance"
              inputMode="decimal"
              placeholder="0,00"
              error={errors.initialBalance}
            />
            <TextField
              label="Date d'ouverture"
              name="openingDate"
              type="date"
              defaultValue={today()}
              error={errors.openingDate}
            />
            <TextField label="Couleur" name="color" type="color" defaultValue="#4f46e5" />
            <TextField
              label="Commentaire"
              name="note"
              placeholder="Facultatif"
              error={errors.note}
              hint={NO_BANK_DATA_HINT}
            />
            {create.error ? (
              <p className="text-sm text-danger sm:col-span-2" role="alert">
                Impossible de créer le compte : {create.error.message}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" loading={create.isPending}>
                Créer le compte
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {accounts.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : accounts.error ? (
        <QueryError error={accounts.error} what="les comptes" onRetry={() => accounts.refetch()} />
      ) : accounts.data.length === 0 ? (
        <EmptyState title="Aucun compte" description="Commence par ajouter ton compte courant." />
      ) : (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {accounts.data.map((a) => {
              const f = forecastOf(a.id);
              return (
                <li key={a.id} className="flex items-center gap-4 px-5 py-4">
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ background: a.color ?? "var(--kf-primary)" }}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/transactions?all=1&accountId=${a.id}`}
                      className="truncate font-medium hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {a.name}
                    </Link>
                    <p className="text-xs text-fg-muted">{ACCOUNT_TYPE_LABELS[a.type]}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums">{money(a.currentBalance)}</p>
                    {f && f.plannedTotal !== 0n ? (
                      <p className="text-xs text-fg-muted tabular-nums">
                        <span className="sr-only">Solde prévisionnel, </span>
                        Fin de mois : {money(f.forecastBalance)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <Button
                      variant="ghost"
                      className="px-2.5"
                      aria-label={`Ajuster le solde de ${a.name}`}
                      title="Ajuster le solde"
                      onClick={() => setAdjusting(a)}
                    >
                      <Scale className="size-4" aria-hidden />
                      <span className="hidden lg:inline">Ajuster le solde</span>
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-2.5"
                      aria-label={`Transférer depuis ${a.name}`}
                      title="Transférer depuis ce compte"
                      disabled={accounts.data.length < 2}
                      onClick={() => setTransferFrom(a.id)}
                    >
                      <ArrowRightLeft className="size-4" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-2.5"
                      aria-label={`Archiver ${a.name}`}
                      title="Archiver"
                      onClick={() => setArchiving(a)}
                    >
                      <Archive className="size-4" aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          {hasPlanned ? (
            <p className="mt-2 px-1 text-xs text-fg-muted">
              « Fin de mois » : solde prévisionnel au dernier jour de{" "}
              {formatMonth(month).toLowerCase()}, qui inclut les échéances prévues du mois (pas
              encore validées).
            </p>
          ) : null}
        </>
      )}

      <Sheet
        open={!!adjusting}
        onClose={() => setAdjusting(null)}
        title="Ajuster le solde"
        description={adjusting?.name}
      >
        {adjusting ? (
          <AdjustBalanceForm account={adjusting} onDone={() => setAdjusting(null)} />
        ) : null}
      </Sheet>
      <Sheet
        open={transferFrom !== null}
        onClose={() => setTransferFrom(null)}
        title="Nouveau transfert"
        description="Entre deux de tes comptes"
      >
        {transferFrom !== null ? (
          <FormReferences queries={[accounts]} what="les comptes">
            <TransferForm
              accounts={accounts.data ?? []}
              defaultFromId={transferFrom || undefined}
              onDone={() => setTransferFrom(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <ConfirmDialog
        open={!!archiving}
        title={`Archiver « ${archiving?.name ?? ""} » ?`}
        description={
          archiving && archiving.currentBalance !== 0n
            ? `Ce compte a encore un solde de ${money(archiving.currentBalance)}. Il sera exclu du patrimoine et des listes de saisie ; son historique est conservé.`
            : "Il sera exclu des listes de saisie ; son historique est conservé."
        }
        confirmLabel="Archiver"
        loading={archive.isPending}
        onConfirm={() => archiving && archive.mutate({ id: archiving.id })}
        onClose={() => setArchiving(null)}
      />
    </>
  );
}
