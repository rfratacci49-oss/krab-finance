"use client";

import { useTRPC } from "@krab/api-client";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Sheet,
  Skeleton,
  cn,
  useToast,
} from "@krab/ui-web";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, Pause, Pencil, Play, Plus, Repeat, Trash2 } from "lucide-react";
import { useState } from "react";
import { FormReferences } from "@/components/form-references";
import { QueryError } from "@/components/query-error";
import { RecurringForm } from "@/components/recurring-form";
import { categoryColor, categoryLabel } from "@/lib/categories";
import { errorMessage } from "@/lib/errors";
import { formatDate, money, signedMoney } from "@/lib/format";
import type { Account, Category, RecurringRule } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";
import { PageHeader } from "../page-header";

export function RecurrencesView() {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const rules = useQuery(trpc.recurring.list.queryOptions());
  const accounts = useQuery(trpc.account.list.queryOptions());
  const categories = useQuery(trpc.category.list.queryOptions());
  const [editing, setEditing] = useState<RecurringRule | "new" | null>(null);
  const [toDelete, setToDelete] = useState<RecurringRule | null>(null);

  const onError = (e: unknown) => toast({ message: errorMessage(e), tone: "error" });
  const pause = useMutation(
    trpc.recurring.pause.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Récurrence mise en pause", tone: "success" });
      },
      onError,
    }),
  );
  const resume = useMutation(
    trpc.recurring.resume.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Récurrence reprise", tone: "success" });
      },
      onError,
    }),
  );
  const remove = useMutation(
    trpc.recurring.delete.mutationOptions({
      onSuccess: async (res) => {
        setToDelete(null);
        await invalidate();
        toast({
          message:
            res.removedPlanned > 0
              ? `Récurrence supprimée (${res.removedPlanned} ${res.removedPlanned > 1 ? "échéances prévues retirées" : "échéance prévue retirée"})`
              : "Récurrence supprimée",
          tone: "success",
        });
      },
      onError,
    }),
  );

  const sorted = rules.data
    ? [...rules.data].sort((a, b) => Number(b.active) - Number(a.active))
    : [];
  const lookups = { accounts: accounts.data ?? [], categories: categories.data ?? [] };
  const newButton = (
    <Button onClick={() => setEditing("new")} disabled={accounts.data?.length === 0}>
      <Plus className="size-4" aria-hidden /> Nouvelle récurrence
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Récurrences"
        description="Loyer, abonnements, salaire, épargne automatique : saisis-les une fois, Krab prévoit les échéances."
        action={newButton}
      />

      {rules.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : rules.error ? (
        <QueryError error={rules.error} what="les récurrences" onRetry={() => rules.refetch()} />
      ) : sorted.length === 0 ? (
        <EmptyState
          title="Aucune récurrence"
          description={
            accounts.data?.length === 0
              ? "Ajoute d'abord un compte depuis la page Comptes."
              : "Crée ton loyer, tes abonnements ou un virement mensuel vers ton livret : chaque échéance apparaîtra dans « Échéances du mois » et dans ton solde prévisionnel."
          }
          action={accounts.data?.length === 0 ? undefined : newButton}
        />
      ) : (
        <ul
          className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface"
          aria-label="Règles récurrentes"
        >
          {sorted.map((r) => (
            <RuleRow
              key={r.id}
              rule={r}
              accounts={lookups.accounts}
              categories={lookups.categories}
              busy={
                (pause.isPending && pause.variables?.id === r.id) ||
                (resume.isPending && resume.variables?.id === r.id)
              }
              onEdit={() => setEditing(r)}
              onToggle={() => (r.active ? pause : resume).mutate({ id: r.id })}
              onDelete={() => setToDelete(r)}
            />
          ))}
        </ul>
      )}

      <Sheet
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nouvelle récurrence" : "Modifier la récurrence"}
        description={
          editing && editing !== "new"
            ? "Les échéances à venir non modifiées seront recalculées ; celles déjà validées ne changent pas."
            : undefined
        }
      >
        {editing ? (
          <FormReferences queries={[accounts, categories]} what="les comptes et catégories">
            <RecurringForm
              key={editing === "new" ? "new" : editing.id}
              rule={editing === "new" ? null : editing}
              accounts={lookups.accounts}
              categories={lookups.categories}
              onDone={() => setEditing(null)}
            />
          </FormReferences>
        ) : null}
      </Sheet>
      <ConfirmDialog
        open={!!toDelete}
        title={`Supprimer la récurrence « ${toDelete?.template?.label ?? ""} » ?`}
        description="Les échéances encore prévues seront supprimées. Les échéances déjà validées restent dans tes transactions."
        confirmLabel="Supprimer"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate({ id: toDelete.id })}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}

function RuleRow({
  rule: r,
  accounts,
  categories,
  busy,
  onEdit,
  onToggle,
  onDelete,
}: {
  rule: RecurringRule;
  accounts: readonly Account[];
  categories: readonly Category[];
  busy: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const t = r.template;
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? "Compte archivé";
  const label = t?.label ?? "Récurrence illisible";
  const isTransfer = t?.type === "transfer";

  let where = "";
  let signed: string | null = null;
  let tone = "text-fg";
  let color = "var(--kf-text-muted)";
  if (t?.type === "transfer") {
    where = `${accountName(t.fromAccountId)} → ${accountName(t.toAccountId)}`;
    signed = money(t.amount);
    tone = "text-transfer";
    color = "var(--kf-transfer)";
  } else if (t) {
    const catId = t.categoryId ?? (t.splits?.length === 1 ? t.splits[0]!.categoryId : null);
    const cat =
      (t.splits?.length ?? 0) > 1
        ? `Ventilée (${t.splits!.length})`
        : (categoryLabel(categories, catId) ?? "Sans catégorie");
    where = `${cat} · ${accountName(t.accountId)}`;
    signed = signedMoney(t.type === "expense" ? -t.amount : t.amount);
    tone = t.type === "expense" ? "text-expense" : "text-income";
    color = categoryColor(categories, catId) ?? "var(--kf-primary)";
  }
  const ended = r.active && !r.nextDate;

  const iconBtn =
    "grid size-11 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 md:size-8";

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-5",
        !r.active && "bg-surface-muted/40",
      )}
    >
      <span
        className="grid size-9 shrink-0 place-items-center rounded-full"
        style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
        aria-hidden
      >
        {isTransfer ? <ArrowRightLeft className="size-4" /> : <Repeat className="size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        {t ? (
          <button
            type="button"
            onClick={onEdit}
            className="max-w-full truncate text-left font-medium hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            {label}
          </button>
        ) : (
          <p className="truncate font-medium">{label}</p>
        )}
        <p className="mt-0.5 text-sm text-fg-muted">
          {r.description}
          {r.endDate ? `, jusqu'au ${formatDate(r.endDate)}` : ""}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span className="truncate">{where}</span>
          {!r.active ? (
            <Badge tone="warning">En pause</Badge>
          ) : ended ? (
            <Badge>Terminée</Badge>
          ) : (
            <Badge tone="primary">Active</Badge>
          )}
          <Badge>{r.autoPost ? "Validation automatique" : "À valider"}</Badge>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("font-semibold tabular-nums", tone)}>{signed ?? "—"}</p>
        <p className="text-xs text-fg-muted">
          {r.nextDate
            ? `Prochaine : ${formatDate(r.nextDate)}`
            : r.active
              ? "Plus d'échéance"
              : "Suspendue"}
        </p>
      </div>
      <div className="-mr-2 flex basis-full items-center justify-end gap-0.5 sm:mr-0 sm:basis-auto">
        {t ? (
          <button
            type="button"
            className={iconBtn}
            onClick={onEdit}
            aria-label={`Modifier ${label}`}
            title="Modifier"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
        ) : null}
        <button
          type="button"
          className={iconBtn}
          onClick={onToggle}
          disabled={busy}
          aria-busy={busy || undefined}
          aria-label={r.active ? `Mettre en pause ${label}` : `Reprendre ${label}`}
          title={r.active ? "Mettre en pause" : "Reprendre"}
        >
          {r.active ? (
            <Pause className="size-4" aria-hidden />
          ) : (
            <Play className="size-4" aria-hidden />
          )}
        </button>
        <button
          type="button"
          className={cn(iconBtn, "hover:text-danger")}
          onClick={onDelete}
          aria-label={`Supprimer ${label}`}
          title="Supprimer"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}
