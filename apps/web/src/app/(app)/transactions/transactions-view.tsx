"use client";

import { useTRPC } from "@krab/api-client";
import { Button, EmptyState, SelectField, Sheet, Skeleton, cn } from "@krab/ui-web";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, Download, Plus, Search, SlidersHorizontal, Upload, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ExportDialog } from "@/components/export-dialog";
import { FormReferences } from "@/components/form-references";
import { projectLabel } from "@/components/project-progress";
import { MonthSwitcher } from "@/components/month-switcher";
import { QueryError } from "@/components/query-error";
import { TransactionForm } from "@/components/transaction-form";
import { TransactionRow } from "@/components/transaction-row";
import { TransferForm } from "@/components/transfer-form";
import { useTransactionActions } from "@/components/use-transaction-actions";
import { categoryOptions } from "@/lib/categories";
import { currentMonth, formatDay, monthBounds } from "@/lib/format";
import type { TransactionItem } from "@/lib/types";
import { PageHeader } from "../page-header";

const PAGE_SIZE = 50;
const TYPE_FILTERS = {
  "": { label: "Tous les types", types: undefined },
  expense: { label: "Dépenses", types: ["expense"] },
  income: { label: "Revenus", types: ["income"] },
  refund: { label: "Remboursements", types: ["refund"] },
  transfer: { label: "Transferts", types: ["transfer"] },
  adjustment: { label: "Ajustements", types: ["adjustment"] },
} as const;
type TypeFilter = keyof typeof TYPE_FILTERS;

type Panel = { kind: "create" } | { kind: "edit"; tx: TransactionItem } | { kind: "transfer" };

export function TransactionsView() {
  const trpc = useTRPC();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [month, setMonth] = useState<string | null>(
    params.get("month") ?? (params.get("all") ? null : currentMonth()),
  );
  const [accountId, setAccountId] = useState(params.get("accountId") ?? "");
  const [categoryId, setCategoryId] = useState(params.get("categoryId") ?? "");
  const [projectId, setProjectId] = useState(params.get("projectId") ?? "");
  const [type, setType] = useState<TypeFilter>("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [pages, setPages] = useState(1);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Recherche différée pour ne pas interroger l'API à chaque frappe.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Les filtres sont reflétés dans l'URL (lien partageable, retour arrière).
  useEffect(() => {
    const q = new URLSearchParams();
    if (month) q.set("month", month);
    else q.set("all", "1");
    if (accountId) q.set("accountId", accountId);
    if (categoryId) q.set("categoryId", categoryId);
    if (projectId) q.set("projectId", projectId);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  }, [month, accountId, categoryId, projectId, pathname, router]);

  const filters = useMemo(
    () => ({
      ...(month ? monthBounds(month) : {}),
      accountId: accountId || undefined,
      categoryId: categoryId || undefined,
      projectId: projectId || undefined,
      types: TYPE_FILTERS[type].types ? [...TYPE_FILTERS[type].types] : undefined,
      search: search || undefined,
    }),
    [month, accountId, categoryId, projectId, type, search],
  );
  useEffect(() => setPages(1), [filters]);

  const accounts = useQuery(trpc.account.list.queryOptions());
  const categories = useQuery(trpc.category.list.queryOptions());
  const projects = useQuery(trpc.project.list.queryOptions());
  const results = useQueries({
    queries: Array.from({ length: pages }, (_, i) =>
      trpc.transaction.list.queryOptions(
        { ...filters, limit: PAGE_SIZE, offset: i * PAGE_SIZE },
        { placeholderData: (prev) => prev },
      ),
    ),
  });
  const { requestDelete, duplicate, dialog } = useTransactionActions();

  const first = results[0]!;
  // Sans filtre de compte, l'API ne renvoie qu'une entrée par transfert (jambe sortante).
  const items = results.flatMap((r) => r.data?.items ?? []);
  const hasMore = results[results.length - 1]?.data?.hasMore ?? false;
  const loadingMore = results.some((r, i) => i > 0 && r.isPending);
  const failedPage = results.find((r, i) => i > 0 && r.error);
  const byDay = new Map<string, TransactionItem[]>();
  for (const t of items) byDay.set(t.date, [...(byDay.get(t.date) ?? []), t]);
  const lookups = {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    projects: projects.data ?? [],
  };
  const hasFilters = !!(accountId || categoryId || projectId || type || search);
  const activeFilters = [accountId, categoryId, projectId, type].filter(Boolean).length;

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Saisie, recherche et filtres des dépenses et revenus."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setExportOpen(true)}>
              <Download className="size-4" aria-hidden /> Exporter
            </Button>
            <Link
              href={
                accountId
                  ? `/transactions/import?accountId=${encodeURIComponent(accountId)}`
                  : "/transactions/import"
              }
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border bg-surface-muted px-4 text-sm font-medium text-fg transition hover:bg-border/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Upload className="size-4" aria-hidden /> Importer
            </Link>
            <Button variant="secondary" onClick={() => setPanel({ kind: "transfer" })}>
              <ArrowRightLeft className="size-4" aria-hidden /> Transfert
            </Button>
            <Button onClick={() => setPanel({ kind: "create" })}>
              <Plus className="size-4" aria-hidden /> Nouvelle transaction
            </Button>
          </div>
        }
      />

      <section aria-label="Filtres" className="mb-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {month ? (
            <MonthSwitcher month={month} onChange={setMonth} />
          ) : (
            <Button variant="secondary" onClick={() => setMonth(currentMonth())}>
              Filtrer par mois
            </Button>
          )}
          <label className="inline-flex items-center gap-2 text-sm text-fg-muted">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={!month}
              onChange={(e) => setMonth(e.target.checked ? null : currentMonth())}
            />
            Toutes les périodes
          </label>
          <div className="relative ml-auto w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted"
              aria-hidden
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Rechercher…"
              aria-label="Rechercher une transaction"
              className="h-10 w-full rounded-lg border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-fg-muted focus:outline-2 focus:outline-offset-1 focus:outline-primary"
            />
          </div>
        </div>
        {/* Sous md, les 4 filtres sont regroupés derrière un bouton pour libérer l'écran. */}
        <Button
          type="button"
          variant="secondary"
          className="min-h-11 w-fit md:hidden"
          aria-expanded={filtersOpen}
          aria-controls="transaction-filters"
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          {activeFilters ? `Filtres (${activeFilters})` : "Filtres"}
        </Button>
        <div
          id="transaction-filters"
          className={cn(
            "grid-cols-2 gap-3 md:grid lg:grid-cols-4",
            filtersOpen ? "grid" : "hidden",
          )}
        >
          <SelectField
            label="Compte"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            options={[
              { value: "", label: "Tous les comptes" },
              ...lookups.accounts.map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
          <SelectField
            label="Catégorie"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            options={[
              { value: "", label: "Toutes les catégories" },
              ...categoryOptions(lookups.categories),
            ]}
          />
          <SelectField
            label="Projet ou enveloppe"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            options={[
              { value: "", label: "Tous les projets et enveloppes" },
              ...lookups.projects.map((p) => ({ value: p.id, label: projectLabel(p) })),
            ]}
          />
          <SelectField
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value as TypeFilter)}
            options={Object.entries(TYPE_FILTERS).map(([value, { label }]) => ({ value, label }))}
          />
        </div>
        {hasFilters ? (
          <button
            type="button"
            className="inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline"
            onClick={() => {
              setAccountId("");
              setCategoryId("");
              setProjectId("");
              setType("");
              setSearchInput("");
            }}
          >
            <X className="size-3" aria-hidden /> Effacer les filtres
          </button>
        ) : null}
      </section>

      {first.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : first.error ? (
        <QueryError error={first.error} what="les transactions" onRetry={() => first.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={hasFilters ? "Aucun résultat" : "Aucune transaction sur cette période"}
          description={
            hasFilters
              ? "Aucune transaction ne correspond à ces filtres. Essaie d'élargir la recherche."
              : "Ajoute ta première dépense ou ton premier revenu pour commencer le suivi."
          }
          action={
            hasFilters ? undefined : (
              <Button onClick={() => setPanel({ kind: "create" })}>
                <Plus className="size-4" aria-hidden /> Nouvelle transaction
              </Button>
            )
          }
        />
      ) : (
        <div
          className={cn("flex flex-col gap-6", first.isPlaceholderData && "opacity-60")}
          aria-busy={first.isFetching}
        >
          {[...byDay.entries()].map(([day, txs]) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="mb-2 px-1 text-sm font-medium text-fg-muted">
                {formatDay(day)}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                {txs.map((tx) => (
                  <TransactionRow
                    key={tx.id}
                    tx={tx}
                    lookups={lookups}
                    mergeTransfer={!accountId}
                    onEdit={() => setPanel({ kind: "edit", tx })}
                    onDuplicate={() => duplicate(tx)}
                    onDelete={() => requestDelete(tx)}
                  />
                ))}
              </ul>
            </section>
          ))}
          {failedPage ? (
            <QueryError
              error={failedPage.error}
              what="la suite des transactions"
              onRetry={() => failedPage.refetch()}
            />
          ) : hasMore ? (
            <Button
              variant="secondary"
              className="self-center"
              loading={loadingMore}
              onClick={() => setPages((p) => p + 1)}
            >
              Afficher plus
            </Button>
          ) : null}
        </div>
      )}

      <Sheet
        open={panel?.kind === "create" || panel?.kind === "edit"}
        onClose={() => setPanel(null)}
        title={panel?.kind === "edit" ? "Modifier la transaction" : "Nouvelle transaction"}
      >
        {panel?.kind === "create" || panel?.kind === "edit" ? (
          <FormReferences
            queries={[accounts, categories, projects]}
            what="les comptes, catégories, projets et enveloppes"
          >
            <TransactionForm
              key={panel.kind === "edit" ? panel.tx.id : "new"}
              transaction={panel.kind === "edit" ? panel.tx : null}
              accounts={lookups.accounts}
              categories={lookups.categories}
              projects={lookups.projects}
              defaults={{ projectId: projectId || undefined }}
              onDone={() => setPanel(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <Sheet
        open={panel?.kind === "transfer"}
        onClose={() => setPanel(null)}
        title="Nouveau transfert"
        description="Entre deux de tes comptes"
      >
        {panel?.kind === "transfer" ? (
          <FormReferences queries={[accounts]} what="les comptes">
            <TransferForm accounts={lookups.accounts} onDone={() => setPanel(null)} />
          </FormReferences>
        ) : null}
      </Sheet>
      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        defaultAccountId={accountId || undefined}
        defaultMonth={month ?? undefined}
      />
      {dialog}
    </>
  );
}
