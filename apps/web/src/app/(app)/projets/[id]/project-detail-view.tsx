"use client";

import { useTRPC } from "@krab/api-client";
import { abs } from "@krab/domain";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  SelectField,
  Sheet,
  Skeleton,
  Stat,
  cn,
  useToast,
} from "@krab/ui-web";
import {
  PROJECT_KINDS,
  PROJECT_KIND_LABELS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
} from "@krab/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Archive, ArrowLeft, CalendarDays, Plus, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProjectProgress, ProjectStatusBadge } from "@/components/project-progress";
import { QueryError } from "@/components/query-error";
import { FormReferences } from "@/components/form-references";
import { PlannedExpenses } from "@/components/planned-expenses";
import { TransactionForm } from "@/components/transaction-form";
import { TransactionRow } from "@/components/transaction-row";
import { useTransactionActions } from "@/components/use-transaction-actions";
import { errorMessage } from "@/lib/errors";
import { formatBp, formatDate, money, moneyInputValue } from "@/lib/format";
import type { ProjectDetail, TransactionItem } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

export function ProjectDetailView({ id }: { id: string }) {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const project = useQuery(trpc.project.get.queryOptions({ id }));
  const txs = useQuery(trpc.transaction.list.queryOptions({ projectId: id, limit: 100 }));
  const accounts = useQuery(trpc.account.list.queryOptions());
  const categories = useQuery(trpc.category.list.queryOptions());
  const projects = useQuery(trpc.project.list.queryOptions({ includeArchived: true }));
  const { requestDelete, duplicate, dialog } = useTransactionActions();
  const router = useRouter();
  /** Saisie d'opération : modification, nouvelle dépense, ou achat d'une dépense prévue. */
  const [panel, setPanel] = useState<
    TransactionItem | "new" | { purchase: ProjectDetail["expenses"][number] } | null
  >(null);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const update = useMutation(
    trpc.project.update.mutationOptions({
      onSuccess: async (p, vars) => {
        setArchiving(false);
        await invalidate();
        toast({
          message: vars.kind
            ? `Type : ${PROJECT_KIND_LABELS[p.kind]}`
            : `Statut : ${p.kind === "envelope" ? ENVELOPE_STATUS_LABELS[p.status] : PROJECT_STATUS_LABELS[p.status]}`,
          tone: "success",
        });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const remove = useMutation(
    trpc.project.delete.mutationOptions({
      onSuccess: async () => {
        setDeleting(false);
        router.push("/projets");
        await invalidate();
        toast({
          message: project.data?.kind === "envelope" ? "Enveloppe supprimée" : "Projet supprimé",
          tone: "success",
        });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  if (project.isPending)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  if (project.error)
    return (
      <>
        <BackLink />
        <QueryError
          error={project.error}
          what="ce projet ou cette enveloppe"
          onRetry={() => project.refetch()}
        />
      </>
    );

  const p = project.data;
  const isEnvelope = p.kind === "envelope";
  /** Projet : cycle de vie complet. Enveloppe : disponible ou archivée. */
  const statusOptions = isEnvelope
    ? (["active", "archived"] as const).map((s) => ({
        value: s,
        label: ENVELOPE_STATUS_LABELS[s],
      }))
    : PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABELS[s] }));
  const lookups = {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    projects: projects.data ?? [],
  };
  const editing = panel && panel !== "new" && !("purchase" in panel) ? panel : null;
  const purchase = panel && panel !== "new" && "purchase" in panel ? panel.purchase : null;

  return (
    <>
      <BackLink />
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span
              className="size-3.5 shrink-0 rounded-full"
              style={{ background: p.color ?? "var(--kf-primary)" }}
              aria-hidden
            />
            <h1 className="truncate text-2xl font-semibold tracking-tight">{p.name}</h1>
            <ProjectStatusBadge project={p} />
          </div>
          {p.description ? <p className="mt-1 text-sm text-fg-muted">{p.description}</p> : null}
          <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted">
            {isEnvelope ? (
              <>
                <Wallet className="size-3.5" aria-hidden />
                Réserve disponible à tout moment
              </>
            ) : (
              <>
                <CalendarDays className="size-3.5" aria-hidden />
                {formatDate(p.startDate)}
                {p.endDate ? ` → ${formatDate(p.endDate)}` : " · sans date de fin"}
              </>
            )}
            {isEnvelope
              ? " · ses dépenses ne font pas baisser le budget du mois"
              : !p.countsInMonthlyBudget
                ? " · hors budget mensuel"
                : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <SelectField
            label="Type"
            className="w-36"
            value={p.kind}
            disabled={update.isPending}
            onChange={(e) =>
              update.mutate({
                id,
                kind: e.target.value as (typeof PROJECT_KINDS)[number],
                // Une enveloppe n'a pas d'échéance : on la rend disponible si elle était terminée.
                ...(e.target.value === "envelope" &&
                (p.status === "planned" || p.status === "completed")
                  ? { status: "active" as const }
                  : {}),
              })
            }
            options={PROJECT_KINDS.map((k) => ({ value: k, label: PROJECT_KIND_LABELS[k] }))}
          />
          <SelectField
            label="Statut"
            className="w-40"
            value={p.status}
            disabled={update.isPending}
            onChange={(e) => {
              const status = e.target.value as (typeof PROJECT_STATUSES)[number];
              if (status === "archived") setArchiving(true);
              else update.mutate({ id, status });
            }}
            options={statusOptions}
          />
          {p.status !== "archived" ? (
            <Button variant="secondary" onClick={() => setArchiving(true)}>
              <Archive className="size-4" aria-hidden /> Archiver
            </Button>
          ) : null}
          <Button variant="ghost" className="text-danger" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" aria-hidden /> Supprimer
          </Button>
        </div>
      </header>

      <section aria-label="Avancement" className="grid gap-4 sm:grid-cols-3">
        <Stat
          label={isEnvelope ? "Réserve" : "Total prévu"}
          value={money(p.target)}
          hint={
            isEnvelope
              ? p.contributed > 0n
                ? `dont ${money(p.contributed)} versés par le budget du mois`
                : `${p.expenses.length} montant${p.expenses.length > 1 ? "s" : ""} réservé${p.expenses.length > 1 ? "s" : ""}`
              : `${p.expenses.length} dépense${p.expenses.length > 1 ? "s" : ""} prévue${p.expenses.length > 1 ? "s" : ""}`
          }
        />
        <Stat
          label={isEnvelope ? "Utilisé" : "Dépensé"}
          value={money(p.spent)}
          hint={`${formatBp(p.progressBp)} ${isEnvelope ? "de la réserve" : "du prévu"}`}
        />
        <Stat
          label={p.remaining < 0n ? "Dépassement" : "Restant"}
          value={money(abs(p.remaining))}
          tone={p.remaining < 0n ? "expense" : undefined}
        />
      </section>
      <div className="mt-4">
        <ProjectProgress project={p} />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <section aria-labelledby="expenses-title">
          <h2 id="expenses-title" className="mb-3 text-base font-semibold">
            {isEnvelope ? "Montants réservés" : "Dépenses prévues"}
          </h2>
          <PlannedExpenses project={p} onRecordPurchase={(e) => setPanel({ purchase: e })} />
        </section>

        <section aria-labelledby="txs-title">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="txs-title" className="text-base font-semibold">
              {isEnvelope ? "Transactions de l'enveloppe" : "Transactions du projet"}
            </h2>
            <Button variant="secondary" className="h-9" onClick={() => setPanel("new")}>
              <Plus className="size-4" aria-hidden /> Ajouter une dépense
            </Button>
          </div>
          {txs.isPending ? (
            <Skeleton className="h-40" />
          ) : txs.error ? (
            <QueryError
              error={txs.error}
              what={isEnvelope ? "les transactions de l'enveloppe" : "les transactions du projet"}
              onRetry={() => txs.refetch()}
            />
          ) : txs.data.items.length === 0 ? (
            <EmptyState
              title="Aucune dépense affectée"
              description={
                isEnvelope
                  ? "Affecte une dépense à cette enveloppe lors de sa saisie pour suivre ce qu'il reste."
                  : "Affecte une dépense à ce projet lors de sa saisie pour suivre l'avancement."
              }
            />
          ) : (
            <>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                {txs.data.items.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    tx={tx}
                    lookups={lookups}
                    onEdit={() => setPanel(tx)}
                    onDuplicate={() => duplicate(tx)}
                    onDelete={() => requestDelete(tx)}
                  />
                ))}
              </ul>
              {txs.data.hasMore ? (
                <Link
                  href={`/transactions?all=1&projectId=${id}`}
                  className={cn(
                    "mt-3 inline-block text-sm font-medium text-primary hover:underline",
                  )}
                >
                  {isEnvelope
                    ? "Voir toutes les transactions de l'enveloppe"
                    : "Voir toutes les transactions du projet"}
                </Link>
              ) : null}
            </>
          )}
        </section>
      </div>

      <Sheet
        open={!!panel}
        onClose={() => setPanel(null)}
        title={
          editing
            ? "Modifier la transaction"
            : isEnvelope
              ? "Nouvelle dépense de l'enveloppe"
              : "Nouvelle dépense du projet"
        }
      >
        {panel ? (
          <FormReferences
            queries={[accounts, categories, projects]}
            what="les comptes, catégories, projets et enveloppes"
          >
            <TransactionForm
              key={editing ? editing.id : purchase ? `purchase-${purchase.id}` : "new"}
              transaction={editing}
              accounts={lookups.accounts}
              categories={lookups.categories}
              projects={lookups.projects}
              defaults={
                purchase
                  ? {
                      projectId: id,
                      projectCategoryId: purchase.id,
                      label: purchase.name,
                      amount: purchase.planned > 0n ? moneyInputValue(purchase.planned) : "",
                    }
                  : { projectId: id }
              }
              onDone={() => setPanel(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <ConfirmDialog
        open={archiving}
        title={`Archiver « ${p.name} » ?`}
        description={
          isEnvelope
            ? "L'enveloppe disparaîtra des listes actives. Ses transactions et son historique sont conservés ; tu pourras la réactiver en changeant son statut."
            : "Le projet disparaîtra des listes actives. Ses transactions et son historique sont conservés ; tu pourras le réactiver en changeant son statut."
        }
        confirmLabel="Archiver"
        loading={update.isPending}
        onConfirm={() => update.mutate({ id, status: "archived" })}
        onClose={() => setArchiving(false)}
      />
      <ConfirmDialog
        open={deleting}
        title={`Supprimer « ${p.name} » ?`}
        description={
          isEnvelope
            ? "L'enveloppe et ses montants réservés seront supprimés définitivement. Les opérations déjà enregistrées restent dans tes comptes, budgets et statistiques, simplement sans enveloppe."
            : "Le projet et ses dépenses prévues seront supprimés définitivement. Les opérations déjà enregistrées restent dans tes comptes, budgets et statistiques, simplement sans projet."
        }
        confirmLabel={isEnvelope ? "Supprimer l'enveloppe" : "Supprimer le projet"}
        loading={remove.isPending}
        onConfirm={() => remove.mutate({ id })}
        onClose={() => setDeleting(false)}
      />
      {dialog}
    </>
  );
}

function BackLink() {
  return (
    <Link
      href="/projets"
      className="mb-4 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
    >
      <ArrowLeft className="size-4" aria-hidden /> Projets et enveloppes
    </Link>
  );
}

/** Une enveloppe n'a pas d'échéance : seuls « disponible » et « archivée » ont un sens. */
const ENVELOPE_STATUS_LABELS: Record<(typeof PROJECT_STATUSES)[number], string> = {
  planned: "Disponible",
  active: "Disponible",
  completed: "Disponible",
  archived: "Archivée",
};
