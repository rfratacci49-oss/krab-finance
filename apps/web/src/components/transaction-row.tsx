"use client";

import { abs } from "@krab/domain";
import { Badge, cn } from "@krab/ui-web";
import { ArrowRightLeft, CalendarClock, Copy, Pencil, Scale, Trash2 } from "lucide-react";
import { categoryColor, categoryLabel } from "@/lib/categories";
import { money, signedMoney } from "@/lib/format";
import type { Account, Category, Project, TransactionItem } from "@/lib/types";

const amountTone: Record<TransactionItem["type"], string> = {
  expense: "text-expense",
  income: "text-income",
  refund: "text-income",
  transfer: "text-transfer",
  adjustment: "text-fg-muted",
};

export interface RowLookups {
  categories: readonly Category[];
  accounts: readonly Account[];
  projects: readonly Project[];
}

export function TransactionRow({
  tx,
  lookups,
  onEdit,
  onDuplicate,
  onDelete,
  mergeTransfer = false,
}: {
  tx: TransactionItem;
  /** Transfert affiché comme un seul mouvement (montant sans signe). */
  mergeTransfer?: boolean;
  lookups: RowLookups;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}) {
  const { categories, accounts, projects } = lookups;
  const accountName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? "Compte";
  const isTransfer = tx.type === "transfer";
  const isAdjustment = tx.type === "adjustment";
  /** Échéance prévue (R6) : ni dans le solde réel ni dans les statistiques tant qu'elle n'est pas validée. */
  const isPlanned = tx.status === "planned";
  const editable = !isTransfer && !isAdjustment;
  const firstSplit = tx.splits[0];
  const split = tx.splits.length > 1;

  let subtitle: string;
  if (isTransfer) {
    // Une seule entrée par transfert sans filtre de compte (jambe sortante, filtrée par l'API) ;
    // le sens est vu depuis `accountId`, la contrepartie est nommée par l'API.
    const other = tx.counterpartAccountName ?? accountName(tx.counterpartAccountId);
    const self = accountName(tx.accountId);
    // Toujours dans le sens de l'argent : source → destination.
    subtitle =
      tx.transferDirection === "in"
        ? `Transfert · ${other} → ${self}`
        : `Transfert · ${self} → ${other}`;
  } else if (isAdjustment) {
    subtitle = `Ajustement · ${accountName(tx.accountId)}`;
  } else {
    const cat = split
      ? `Ventilée (${tx.splits.length})`
      : (categoryLabel(categories, firstSplit?.categoryId) ?? "Sans catégorie");
    subtitle = `${cat} · ${accountName(tx.accountId)}`;
  }
  const projectIds = [...new Set(tx.splits.map((s) => s.projectId).filter(Boolean))];
  const color = isTransfer
    ? "var(--kf-transfer)"
    : isAdjustment
      ? "var(--kf-text-muted)"
      : split
        ? "var(--kf-primary)"
        : (categoryColor(categories, firstSplit?.categoryId) ?? "var(--kf-text-muted)");

  const iconBtn =
    "grid size-11 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary md:size-8";

  return (
    <li
      className={cn(
        "group flex flex-wrap items-center gap-x-3 px-4 py-3 sm:flex-nowrap sm:px-5",
        isPlanned && "bg-surface-muted/50",
      )}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full",
          isPlanned && "border border-dashed border-current",
        )}
        style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
        aria-hidden
      >
        {isPlanned ? (
          <CalendarClock className="size-4" />
        ) : isTransfer ? (
          <ArrowRightLeft className="size-4" />
        ) : isAdjustment ? (
          <Scale className="size-4" />
        ) : (
          <span className="size-2.5 rounded-full" style={{ background: color }} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        {editable && onEdit ? (
          <button
            type="button"
            onClick={onEdit}
            className="max-w-full truncate text-left font-medium hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            {tx.label}
          </button>
        ) : (
          <p className="truncate font-medium">{tx.label}</p>
        )}
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span className="truncate">{subtitle}</span>
          {tx.type === "refund" ? <Badge tone="income">Remboursement</Badge> : null}
          {isPlanned ? (
            <Badge tone="primary" className="border-dashed">
              Prévue
            </Badge>
          ) : null}
          {tx.status === "pending" ? <Badge>En attente</Badge> : null}
          {projectIds.map((id) => (
            <Badge key={id} tone="primary">
              {projects.find((p) => p.id === id)?.name ?? "Projet"}
            </Badge>
          ))}
        </div>
      </div>
      <p
        className={cn(
          "shrink-0 text-right font-semibold tabular-nums",
          amountTone[tx.type],
          isPlanned && "font-medium italic",
        )}
        title={isPlanned ? "Prévue : pas encore comptée dans le solde" : undefined}
      >
        {isTransfer && mergeTransfer ? money(abs(tx.amount)) : signedMoney(tx.amount)}
      </p>
      {/* Sous sm, les actions (cibles de 44 px) passent sous le libellé pour ne pas le tronquer. */}
      <div className="-mr-2 -mb-2 flex basis-full items-center justify-end gap-0.5 sm:mr-0 sm:mb-0 sm:shrink-0 sm:basis-auto sm:opacity-60 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {editable && onEdit ? (
          <button
            type="button"
            className={iconBtn}
            onClick={onEdit}
            aria-label={`Modifier ${tx.label}`}
            title="Modifier"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
        ) : null}
        {editable && onDuplicate ? (
          <button
            type="button"
            className={iconBtn}
            onClick={onDuplicate}
            aria-label={`Dupliquer ${tx.label}`}
            title="Dupliquer à la date du jour"
          >
            <Copy className="size-4" aria-hidden />
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            className={cn(iconBtn, "hover:text-danger")}
            onClick={onDelete}
            aria-label={`Supprimer ${tx.label}`}
            title="Supprimer"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        ) : null}
      </div>
    </li>
  );
}
