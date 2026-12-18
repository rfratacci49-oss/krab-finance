"use client";

import { useTRPC } from "@krab/api-client";
import { abs, percentBasisPoints } from "@krab/domain";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ProgressBar,
  SelectField,
  Sheet,
  Skeleton,
  Stat,
  cn,
  useToast,
} from "@krab/ui-web";
import { PROJECT_STATUSES, PROJECT_STATUS_LABELS } from "@krab/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Archive, ArrowLeft, CalendarDays, Plus } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { ProjectProgress, ProjectStatusBadge } from "@/components/project-progress";
import { QueryError } from "@/components/query-error";
import { FormReferences } from "@/components/form-references";
import { TransactionForm } from "@/components/transaction-form";
import { TransactionRow } from "@/components/transaction-row";
import { useTransactionActions } from "@/components/use-transaction-actions";
import { errorMessage } from "@/lib/errors";
import { bpToPercent, formatBp, formatDate, money } from "@/lib/format";
import type { TransactionItem } from "@/lib/types";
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
  const [panel, setPanel] = useState<TransactionItem | "new" | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [newCategory, setNewCategory] = useState("");

  const update = useMutation(
    trpc.project.update.mutationOptions({
      onSuccess: async (p) => {
        setArchiving(false);
        await invalidate();
        toast({ message: `Statut : ${PROJECT_STATUS_LABELS[p.status]}`, tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const addCategory = useMutation(
    trpc.project.addCategory.mutationOptions({
      onSuccess: async () => {
        setNewCategory("");
        await invalidate();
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
        <QueryError error={project.error} what="ce projet" onRetry={() => project.refetch()} />
      </>
    );

  const p = project.data;
  const lookups = {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    projects: projects.data ?? [],
  };
  const categoryRows = [
    ...p.categories.map((c) => ({ id: c.id, name: c.name, spent: c.spent })),
    ...(p.uncategorizedSpent !== 0n
      ? [{ id: "none", name: "Sans catégorie de projet", spent: p.uncategorizedSpent }]
      : []),
  ];

  function onAddCategory(e: FormEvent) {
    e.preventDefault();
    if (newCategory.trim()) addCategory.mutate({ projectId: id, name: newCategory.trim() });
  }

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
            <ProjectStatusBadge status={p.status} />
          </div>
          {p.description ? <p className="mt-1 text-sm text-fg-muted">{p.description}</p> : null}
          <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted">
            <CalendarDays className="size-3.5" aria-hidden />
            {formatDate(p.startDate)}
            {p.endDate ? ` → ${formatDate(p.endDate)}` : " · sans date de fin"}
            {!p.countsInMonthlyBudget ? " · hors budget mensuel" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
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
            options={PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABELS[s] }))}
          />
          {p.status !== "archived" ? (
            <Button variant="secondary" onClick={() => setArchiving(true)}>
              <Archive className="size-4" aria-hidden /> Archiver
            </Button>
          ) : null}
        </div>
      </header>

      <section aria-label="Avancement" className="grid gap-4 sm:grid-cols-3">
        <Stat label="Budget cible" value={money(p.target)} />
        <Stat
          label="Dépensé"
          value={money(p.spent)}
          hint={`${formatBp(p.progressBp)} de la cible`}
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

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section aria-labelledby="cats-title">
          <h2 id="cats-title" className="mb-3 text-base font-semibold">
            Par catégorie de projet
          </h2>
          <Card className="flex flex-col gap-4">
            {categoryRows.length === 0 ? (
              <p className="text-sm text-fg-muted">
                Aucune catégorie de projet pour l&apos;instant.
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {categoryRows.map((c) => {
                  // Part de la cible consommée par la catégorie (points de base, @krab/domain).
                  const bp = percentBasisPoints(c.spent, p.target);
                  return (
                    <li key={c.id}>
                      <div className="mb-1 flex justify-between gap-2 text-sm">
                        <span className="truncate">{c.name}</span>
                        <span className="font-medium tabular-nums">{money(c.spent)}</span>
                      </div>
                      <ProgressBar
                        percent={bpToPercent(bp)}
                        label={`${c.name} : ${formatBp(bp)} de la cible`}
                      />
                      <p className="mt-1 text-xs text-fg-muted tabular-nums">
                        {formatBp(bp)} de la cible
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
            <form onSubmit={onAddCategory} className="flex gap-2 border-t border-border pt-4">
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Nouvelle catégorie"
                aria-label="Nouvelle catégorie de projet"
                maxLength={60}
                className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary"
              />
              <Button type="submit" variant="secondary" loading={addCategory.isPending}>
                <Plus className="size-4" aria-hidden /> Ajouter
              </Button>
            </form>
          </Card>
        </section>

        <section aria-labelledby="txs-title">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="txs-title" className="text-base font-semibold">
              Transactions du projet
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
              what="les transactions du projet"
              onRetry={() => txs.refetch()}
            />
          ) : txs.data.items.length === 0 ? (
            <EmptyState
              title="Aucune dépense affectée"
              description="Affecte une dépense à ce projet lors de sa saisie pour suivre l'avancement."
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
                  Voir toutes les transactions du projet
                </Link>
              ) : null}
            </>
          )}
        </section>
      </div>

      <Sheet
        open={!!panel}
        onClose={() => setPanel(null)}
        title={panel === "new" ? "Nouvelle dépense du projet" : "Modifier la transaction"}
      >
        {panel ? (
          <FormReferences
            queries={[accounts, categories, projects]}
            what="les comptes, catégories et projets"
          >
            <TransactionForm
              key={panel === "new" ? "new" : panel.id}
              transaction={panel === "new" ? null : panel}
              accounts={lookups.accounts}
              categories={lookups.categories}
              projects={lookups.projects}
              defaults={{ projectId: id }}
              onDone={() => setPanel(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <ConfirmDialog
        open={archiving}
        title={`Archiver « ${p.name} » ?`}
        description="Le projet disparaîtra des listes actives. Ses transactions et son historique sont conservés ; tu pourras le réactiver en changeant son statut."
        confirmLabel="Archiver"
        loading={update.isPending}
        onConfirm={() => update.mutate({ id, status: "archived" })}
        onClose={() => setArchiving(false)}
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
      <ArrowLeft className="size-4" aria-hidden /> Projets
    </Link>
  );
}
