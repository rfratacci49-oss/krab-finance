"use client";

import { Badge, Button, cn } from "@krab/ui-web";
import { Info } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { categoryOptions } from "@/lib/categories";
import { formatDate, signedMoney } from "@/lib/format";
import type { Account, Category, Outputs } from "@/lib/types";

export type ImportKind = "expense" | "income" | "refund" | "transfer";
type Preview = Outputs["bankImport"]["preview"][number];
export type ImportStatus = Preview["status"];

/** Ligne du relevé après rapprochement, avec les choix de l'utilisateur. */
export interface ReviewRow {
  key: string;
  line: number;
  date: string;
  label: string;
  /** Centimes signés (négatif = sortie). */
  amount: bigint;
  status: ImportStatus;
  match: Preview["match"];
  checked: boolean;
  kind: ImportKind;
  categoryId: string;
  counterpartAccountId: string;
}

/** Ligne importable (cochée, pas déjà importée). */
export const isSelected = (r: ReviewRow) => r.checked && r.status !== "imported";
/** Transfert coché sans autre compte : bloque l'import. */
export const missingCounterpart = (r: ReviewRow) =>
  isSelected(r) && r.status !== "planned" && r.kind === "transfer" && !r.counterpartAccountId;

const KIND_LABELS: Record<ImportKind, string> = {
  expense: "Dépense",
  income: "Revenu",
  refund: "Remboursement",
  transfer: "Transfert",
};
const STATUS: Record<
  ImportStatus,
  { label: string; tone: "primary" | "neutral" | "warning" | "transfer" }
> = {
  new: { label: "Nouvelle", tone: "primary" },
  planned: { label: "Échéance", tone: "transfer" },
  duplicate: { label: "Doublon probable", tone: "warning" },
  imported: { label: "Déjà importée", tone: "neutral" },
};

const FIRST_PAGE = 100;
const MORE = 200;

const control =
  "h-9 w-full min-w-36 rounded-lg border border-border bg-surface px-2 text-sm text-fg " +
  "focus:outline-2 focus:outline-offset-1 focus:outline-primary aria-invalid:border-danger " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** « 42 nouvelles, 3 échéances, 2 doublons probables, 10 déjà importées » */
export function statusSummary(rows: readonly ReviewRow[]) {
  const count = { new: 0, planned: 0, duplicate: 0, imported: 0 };
  for (const r of rows) count[r.status]++;
  return [
    count.new && plural(count.new, "nouvelle", "nouvelles"),
    count.planned && plural(count.planned, "échéance", "échéances"),
    count.duplicate && plural(count.duplicate, "doublon probable", "doublons probables"),
    count.imported && `${count.imported} déjà importée${count.imported > 1 ? "s" : ""}`,
  ]
    .filter(Boolean)
    .join(", ");
}

type Option = { value: string; label: string };
interface RowOptions {
  expense: Option[];
  income: Option[];
  accounts: Option[];
  canTransfer: boolean;
}

export interface ReviewTableProps {
  rows: readonly ReviewRow[];
  accountId: string;
  accounts: readonly Account[];
  categories: readonly Category[];
  /** Import en cours ou terminé : plus de modification. */
  locked: boolean;
  onChange: (update: (rows: ReviewRow[]) => ReviewRow[]) => void;
}

/**
 * Étape 3 : tableau des lignes du relevé. Les gros relevés (milliers de lignes) sont affichés par
 * tranches et chaque ligne est mémoïsée : modifier une ligne ne redessine qu'elle.
 */
export function ReviewTable({
  rows,
  accountId,
  accounts,
  categories,
  locked,
  onChange,
}: ReviewTableProps) {
  const [visible, setVisible] = useState(FIRST_PAGE);
  const allRef = useRef<HTMLInputElement>(null);

  const options = useMemo<RowOptions>(() => {
    const others = accounts.filter((a) => a.id !== accountId);
    return {
      expense: [{ value: "", label: "Sans catégorie" }, ...categoryOptions(categories, "expense")],
      income: [{ value: "", label: "Sans catégorie" }, ...categoryOptions(categories, "income")],
      accounts: [
        { value: "", label: "Choisis le compte" },
        ...others.map((a) => ({ value: a.id, label: a.name })),
      ],
      canTransfer: others.length > 0,
    };
  }, [accounts, accountId, categories]);
  const onlyOther = options.accounts.length === 2 ? options.accounts[1]!.value : "";

  const { eligible, allChecked, someChecked } = useMemo(() => {
    const eligible = rows.filter((r) => r.status === "new" || r.status === "planned");
    return {
      eligible: eligible.length,
      allChecked: eligible.length > 0 && eligible.every((r) => r.checked),
      someChecked: rows.some(isSelected),
    };
  }, [rows]);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = someChecked && !allChecked;
  }, [someChecked, allChecked]);

  // Callbacks stables (onChange l'est aussi) : les lignes mémoïsées ne sont pas redessinées.
  const update = useMemo(
    () => (index: number, patch: Partial<ReviewRow>) =>
      onChange((rs) => {
        const next = rs.slice();
        next[index] = { ...rs[index]!, ...patch };
        return next;
      }),
    [onChange],
  );

  function toggleAll(checked: boolean) {
    onChange((rs) =>
      rs.map((r) => {
        // Les doublons probables restent à cocher un par un ; « tout décocher » les décoche aussi.
        const target =
          r.status === "new" || r.status === "planned"
            ? checked
            : r.status === "duplicate" && !checked
              ? false
              : r.checked;
        return target === r.checked ? r : { ...r, checked: target };
      }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium">{statusSummary(rows)}</p>
        <p className="flex items-start gap-2 rounded-lg bg-surface-muted px-3 py-2 text-sm text-fg-muted">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>
            Un virement vers ton propre livret doit être marqué <strong>Transfert</strong> pour ne
            pas être compté comme une dépense.
          </span>
        </p>
        <div className="flex items-start gap-2.5">
          <input
            ref={allRef}
            id="import-check-all"
            type="checkbox"
            className="mt-0.5 size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            checked={allChecked}
            disabled={locked || eligible === 0}
            aria-describedby="import-check-all-hint"
            onChange={(e) => toggleAll(e.target.checked)}
          />
          <div>
            <label htmlFor="import-check-all" className="text-sm font-medium">
              Tout cocher
            </label>
            <p id="import-check-all-hint" className="text-xs text-fg-muted">
              Les doublons probables restent à cocher un par un.
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <caption className="sr-only">Opérations du relevé à vérifier</caption>
          <thead className="bg-surface-muted text-xs text-fg-muted">
            <tr>
              <th scope="col" className="w-10 px-3 py-2 font-medium">
                <span className="sr-only">Importer</span>
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Date
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Libellé
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Montant
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Statut
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Type
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Catégorie ou compte
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.slice(0, visible).map((row, i) => (
              <ReviewLine
                key={row.key}
                row={row}
                index={i}
                options={options}
                onlyOther={onlyOther}
                locked={locked}
                onUpdate={update}
              />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > visible ? (
        <Button
          type="button"
          variant="secondary"
          className="self-center"
          onClick={() => setVisible((v) => v + MORE)}
        >
          Afficher {Math.min(MORE, rows.length - visible)} lignes de plus ({rows.length - visible}{" "}
          restantes)
        </Button>
      ) : null}
    </div>
  );
}

const ReviewLine = memo(function ReviewLine({
  row,
  index,
  options,
  onlyOther,
  locked,
  onUpdate,
}: {
  row: ReviewRow;
  index: number;
  options: RowOptions;
  onlyOther: string;
  locked: boolean;
  onUpdate: (index: number, patch: Partial<ReviewRow>) => void;
}) {
  const id = `import-row-${index}`;
  const imported = row.status === "imported";
  const editable = row.status === "new" || row.status === "duplicate";
  const negative = row.amount < 0n;
  const kinds: ImportKind[] = negative
    ? ["expense", ...(options.canTransfer ? (["transfer"] as const) : [])]
    : ["income", "refund", ...(options.canTransfer ? (["transfer"] as const) : [])];
  const catOptions = row.kind === "income" ? options.income : options.expense;
  const status = STATUS[row.status];

  function changeKind(kind: ImportKind) {
    const nextCats = kind === "income" ? options.income : options.expense;
    onUpdate(index, {
      kind,
      categoryId:
        kind !== "transfer" && nextCats.some((o) => o.value === row.categoryId)
          ? row.categoryId
          : "",
      counterpartAccountId:
        kind === "transfer" ? row.counterpartAccountId || onlyOther : row.counterpartAccountId,
    });
  }

  return (
    <tr className={cn(imported && "bg-surface-muted text-fg-muted opacity-70")}>
      <td className="px-3 py-2 align-top">
        <input
          type="checkbox"
          className="mt-2 size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed"
          checked={!imported && row.checked}
          disabled={imported || locked}
          aria-labelledby={`${id}-label`}
          aria-describedby={row.match || imported ? `${id}-detail` : undefined}
          onChange={(e) => onUpdate(index, { checked: e.target.checked })}
        />
      </td>
      <td className="px-3 py-2 align-top whitespace-nowrap">
        <span className="leading-9">{formatDate(row.date)}</span>
      </td>
      <td className="max-w-80 px-3 py-2 align-top">
        <p id={`${id}-label`} className="pt-2 break-words">
          {row.label}
        </p>
        {row.status === "planned" && row.match ? (
          <p id={`${id}-detail`} className="mt-0.5 text-xs text-fg-muted">
            Valide l&apos;échéance prévue « {row.match.label} » du {formatDate(row.match.date)}
          </p>
        ) : row.status === "duplicate" && row.match ? (
          <p id={`${id}-detail`} className="mt-0.5 text-xs text-warning">
            Déjà saisie le {formatDate(row.match.date)} : {row.match.label}
          </p>
        ) : imported ? (
          <p id={`${id}-detail`} className="mt-0.5 text-xs">
            Déjà importée
          </p>
        ) : null}
      </td>
      <td
        className={cn(
          "px-3 py-2 text-right align-top font-medium whitespace-nowrap tabular-nums",
          !imported && (negative ? "text-expense" : "text-income"),
        )}
      >
        <span className="leading-9">{signedMoney(row.amount)}</span>
      </td>
      <td className="px-3 py-2 align-top">
        <span className="inline-flex h-9 items-center">
          <Badge tone={status.tone}>{status.label}</Badge>
        </span>
      </td>
      <td className="px-3 py-2 align-top">
        {editable ? (
          <select
            className={control}
            aria-label={`Type : ${row.label}`}
            value={row.kind}
            disabled={locked}
            onChange={(e) => changeKind(e.target.value as ImportKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        ) : (
          <span className="leading-9 text-fg-muted">
            {row.status === "planned" ? "Échéance prévue" : "—"}
          </span>
        )}
      </td>
      <td className="px-3 py-2 align-top">
        {!editable ? (
          <span className="leading-9 text-fg-muted">—</span>
        ) : row.kind === "transfer" ? (
          <select
            className={control}
            aria-label={`Autre compte : ${row.label}`}
            value={row.counterpartAccountId}
            disabled={locked}
            aria-invalid={missingCounterpart(row) || undefined}
            onChange={(e) => onUpdate(index, { counterpartAccountId: e.target.value })}
          >
            {options.accounts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <select
            className={control}
            aria-label={`Catégorie : ${row.label}`}
            value={row.categoryId}
            disabled={locked}
            onChange={(e) => onUpdate(index, { categoryId: e.target.value })}
          >
            {catOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </td>
    </tr>
  );
});
