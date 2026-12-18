"use client";

import { abs, labelSignature } from "@krab/domain";
import { Badge, Button, cn } from "@krab/ui-web";
import { CalendarCheck, Info } from "lucide-react";
import { type RefObject, memo, useEffect, useMemo, useRef } from "react";
import { categoryOptions } from "@/lib/categories";
import { formatDate, money, signedMoney } from "@/lib/format";
import type { Account, Category, Outputs } from "@/lib/types";

export type ImportKind = "expense" | "income" | "refund" | "transfer";
type Preview = Outputs["bankImport"]["preview"][number];
export type ImportStatus = Preview["status"];

/** Ligne du relevé après rapprochement, avec les choix de l'utilisateur. */
export interface ReviewRow {
  /** Empreinte SHA-256 de la clé d'import (identifiant stable de la ligne). */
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
const STATUS: Record<ImportStatus, { label: string; tone: "primary" | "neutral" | "warning" }> = {
  new: { label: "Nouvelle", tone: "neutral" },
  planned: { label: "Échéance prévue", tone: "primary" },
  duplicate: { label: "Doublon probable", tone: "warning" },
  imported: { label: "Déjà importée", tone: "neutral" },
};

/** Lignes affichées d'abord, puis par tranche (« Afficher … lignes de plus »). */
export const FIRST_PAGE = 100;
export const MORE = 200;

const control =
  "h-11 w-full min-w-36 rounded-lg border border-border bg-surface px-2 text-sm text-fg md:h-9 " +
  "focus:outline-2 focus:outline-offset-1 focus:outline-primary aria-invalid:border-danger " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** « 05/12 » */
const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** « 42 nouvelles, 3 échéances prévues, 2 doublons probables (non cochés), 10 déjà importées » */
export function statusSummary(rows: readonly ReviewRow[]) {
  const count = { new: 0, planned: 0, duplicate: 0, imported: 0 };
  let duplicatesChecked = 0;
  for (const r of rows) {
    count[r.status]++;
    if (r.status === "duplicate" && r.checked) duplicatesChecked++;
  }
  const dup = count.duplicate;
  const dupState =
    duplicatesChecked === 0
      ? dup > 1
        ? "non cochés"
        : "non coché"
      : duplicatesChecked === dup
        ? dup > 1
          ? "cochés"
          : "coché"
        : `${duplicatesChecked} coché${duplicatesChecked > 1 ? "s" : ""}`;
  return [
    count.new && plural(count.new, "nouvelle", "nouvelles"),
    count.planned && plural(count.planned, "échéance prévue", "échéances prévues"),
    dup && `${plural(dup, "doublon probable", "doublons probables")} (${dupState})`,
    count.imported && `${count.imported} déjà importée${count.imported > 1 ? "s" : ""}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * « Tu vas importer 3 opérations : 4,20 € de dépenses, 2 150,00 € de revenus, 200,00 € de
 * transferts. » Montants en centimes (bigint), en valeur absolue, par type.
 */
export function importRecap(rows: readonly ReviewRow[]) {
  let count = 0;
  const total = { expense: 0n, income: 0n, refund: 0n, transfer: 0n };
  for (const r of rows) {
    if (!isSelected(r)) continue;
    count++;
    const kind: ImportKind =
      r.status === "planned" && r.match
        ? r.match.type === "transfer"
          ? "transfer"
          : r.amount < 0n
            ? "expense"
            : "income"
        : r.kind;
    total[kind] += abs(r.amount);
  }
  const parts = [
    total.expense && `${money(total.expense)} de dépenses`,
    total.income && `${money(total.income)} de revenus`,
    total.refund && `${money(total.refund)} de remboursements`,
    total.transfer && `${money(total.transfer)} de transferts`,
  ].filter(Boolean);
  return count
    ? `Tu vas importer ${plural(count, "opération", "opérations")} : ${parts.join(", ")}.`
    : null;
}

/** Libellés typiques d'un virement vers (ou depuis) l'épargne. */
const SAVINGS_LABEL = /livret|[eé]pargne|\bLDDS\b|\bPEL\b|assurance.?vie/i;
const SAVINGS_TYPES = new Set(["savings", "savings_regulated", "investment"]);

type Option = { value: string; label: string };
interface OtherAccount {
  id: string;
  name: string;
  /** Signature du nom (`labelSignature`), pour le retrouver dans un libellé. */
  sig: string;
  savings: boolean;
}
interface RowOptions {
  expense: Option[];
  income: Option[];
  /** Autre compte d'un transfert sortant (« Vers Livret A ») ou entrant (« Depuis Livret A »). */
  to: Option[];
  from: Option[];
  others: OtherAccount[];
}

/** Compte cité dans le libellé, ou épargne évoquée : la ligne ressemble à un transfert. */
function transferHint(row: ReviewRow, others: readonly OtherAccount[]) {
  const sig = ` ${labelSignature(row.label)} `;
  const named = others.find((a) => a.sig.length >= 4 && sig.includes(` ${a.sig} `));
  if (named) return { accountId: named.id, name: named.name };
  if (!SAVINGS_LABEL.test(row.label)) return null;
  const savings = others.filter((a) => a.savings);
  return savings.length === 1
    ? { accountId: savings[0]!.id, name: savings[0]!.name }
    : { accountId: "", name: null };
}

export interface ReviewTableProps {
  rows: readonly ReviewRow[];
  accountId: string;
  accounts: readonly Account[];
  categories: readonly Category[];
  /** Import en cours ou terminé : plus de modification. */
  locked: boolean;
  /** Une tentative d'import a échoué faute d'autre compte : les listes concernées sont signalées. */
  showErrors: boolean;
  /** Nombre de lignes affichées. */
  visible: number;
  onShowMore: () => void;
  onChange: (update: (rows: ReviewRow[]) => ReviewRow[]) => void;
}

/** Identifiant de la liste « compte lié » d'une ligne (focus après une tentative d'import). */
export const counterpartFieldId = (index: number) => `import-row-${index}-counterpart`;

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
  showErrors,
  visible,
  onShowMore,
  onChange,
}: ReviewTableProps) {
  const allRef = useRef<HTMLInputElement>(null);
  /** Dernier autre compte choisi : proposé quand une autre ligne passe en Transfert. */
  const lastCounterpart = useRef("");

  const options = useMemo<RowOptions>(() => {
    const others = accounts.filter((a) => a.id !== accountId);
    const placeholder = { value: "", label: "Choisis le compte" };
    return {
      expense: [{ value: "", label: "Sans catégorie" }, ...categoryOptions(categories, "expense")],
      income: [{ value: "", label: "Sans catégorie" }, ...categoryOptions(categories, "income")],
      to: [placeholder, ...others.map((a) => ({ value: a.id, label: `Vers ${a.name}` }))],
      from: [placeholder, ...others.map((a) => ({ value: a.id, label: `Depuis ${a.name}` }))],
      others: others.map((a) => ({
        id: a.id,
        name: a.name,
        sig: labelSignature(a.name),
        savings: SAVINGS_TYPES.has(a.type),
      })),
    };
  }, [accounts, accountId, categories]);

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
        <label className="flex w-fit cursor-pointer items-center gap-1 text-sm font-medium">
          <span className="grid size-11 place-items-center">
            <input
              ref={allRef}
              type="checkbox"
              className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              checked={allChecked}
              disabled={locked || eligible === 0}
              onChange={(e) => toggleAll(e.target.checked)}
            />
          </span>
          Tout cocher (sauf doublons probables)
        </label>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <caption className="sr-only">Opérations du relevé à vérifier</caption>
          <thead className="bg-surface-muted text-xs text-fg-muted">
            <tr>
              <th scope="col" className="w-12 px-1 py-2 font-medium">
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
                Catégorie ou compte lié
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
                lastCounterpart={lastCounterpart}
                locked={locked}
                showErrors={showErrors}
                onUpdate={update}
              />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > visible ? (
        <Button type="button" variant="secondary" className="self-center" onClick={onShowMore}>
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
  lastCounterpart,
  locked,
  showErrors,
  onUpdate,
}: {
  row: ReviewRow;
  index: number;
  options: RowOptions;
  lastCounterpart: RefObject<string>;
  locked: boolean;
  showErrors: boolean;
  onUpdate: (index: number, patch: Partial<ReviewRow>) => void;
}) {
  const id = `import-row-${index}`;
  const imported = row.status === "imported";
  const editable = row.status === "new" || row.status === "duplicate";
  const negative = row.amount < 0n;
  const canTransfer = options.others.length > 0;
  const kinds: ImportKind[] = negative
    ? ["expense", ...(canTransfer ? (["transfer"] as const) : [])]
    : ["income", "refund", ...(canTransfer ? (["transfer"] as const) : [])];
  const catOptions = row.kind === "income" ? options.income : options.expense;
  const accountOptions = negative ? options.to : options.from;
  const status = STATUS[row.status];
  const hint =
    editable && canTransfer && row.kind !== "transfer" ? transferHint(row, options.others) : null;
  const name = `${row.label}, ${formatDate(row.date)}, ${signedMoney(row.amount)}`;
  const describedBy =
    [row.match || imported ? `${id}-detail` : null, hint ? `${id}-hint` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  function changeKind(kind: ImportKind, suggested = "") {
    const nextCats = kind === "income" ? options.income : options.expense;
    const valid = (v: string) => !!v && options.others.some((a) => a.id === v);
    const only = options.others.length === 1 ? options.others[0]!.id : "";
    onUpdate(index, {
      kind,
      categoryId:
        kind !== "transfer" && nextCats.some((o) => o.value === row.categoryId)
          ? row.categoryId
          : "",
      counterpartAccountId:
        kind === "transfer"
          ? ([row.counterpartAccountId, suggested, lastCounterpart.current, only].find(valid) ?? "")
          : row.counterpartAccountId,
    });
  }

  return (
    <tr className={cn(imported && "bg-surface-muted text-fg-muted")}>
      <td className="px-1 py-1 align-top">
        <label className="grid size-11 cursor-pointer place-items-center has-[:disabled]:cursor-not-allowed">
          <input
            type="checkbox"
            className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed"
            checked={!imported && row.checked}
            disabled={imported || locked}
            aria-labelledby={`${id}-date ${id}-label ${id}-amount`}
            aria-describedby={describedBy}
            onChange={(e) => onUpdate(index, { checked: e.target.checked })}
          />
        </label>
      </td>
      <td className="px-3 py-2 align-top whitespace-nowrap">
        <span id={`${id}-date`} className="inline-flex h-9 items-center">
          {formatDate(row.date)}
        </span>
      </td>
      <td className="max-w-80 px-3 py-2 align-top">
        <p id={`${id}-label`} className="pt-2 break-words">
          {row.label}
        </p>
        {row.status === "planned" && row.match ? (
          <div className="mt-0.5 flex flex-col items-start gap-1">
            <p id={`${id}-detail`} className="text-xs text-fg-muted">
              Correspond à l&apos;échéance prévue « {row.match.label} » du{" "}
              {dayMonth(row.match.date)} : elle sera validée.
              {row.match.amount !== row.amount
                ? ` Montant prévu : ${signedMoney(row.match.amount)}.`
                : ""}
            </p>
            {locked ? null : (
              <Button
                type="button"
                variant="ghost"
                className="h-11 px-2 text-xs md:h-8"
                aria-describedby={`${id}-label`}
                onClick={() => onUpdate(index, { status: "new", match: null, checked: true })}
              >
                Ce n&apos;est pas cette échéance
              </Button>
            )}
          </div>
        ) : row.status === "duplicate" && row.match ? (
          <p id={`${id}-detail`} className="mt-0.5 text-xs text-warning">
            Déjà saisie le {formatDate(row.match.date)} : {row.match.label}
          </p>
        ) : imported ? (
          <p id={`${id}-detail`} className="mt-0.5 text-xs">
            Déjà importée
          </p>
        ) : null}
        {hint ? (
          <div className="mt-1 flex flex-wrap items-center gap-x-2">
            <p id={`${id}-hint`} className="text-xs text-warning">
              Ressemble à un virement {negative ? "vers" : "depuis"}{" "}
              {hint.name ? `ton compte ${hint.name}` : "ton épargne"}
            </p>
            {locked ? null : (
              <Button
                type="button"
                variant="ghost"
                className="h-11 px-2 text-xs md:h-8"
                aria-describedby={`${id}-label`}
                onClick={() => changeKind("transfer", hint.accountId)}
              >
                Marquer Transfert
              </Button>
            )}
          </div>
        ) : null}
      </td>
      <td
        className={cn(
          "px-3 py-2 text-right align-top font-medium whitespace-nowrap tabular-nums",
          !imported && (negative ? "text-expense" : "text-income"),
        )}
      >
        <span id={`${id}-amount`} className="inline-flex h-9 items-center">
          {signedMoney(row.amount)}
        </span>
      </td>
      <td className="px-3 py-2 align-top">
        <span className="inline-flex h-9 items-center">
          <Badge tone={status.tone} className="gap-1">
            {row.status === "planned" ? <CalendarCheck className="size-3" aria-hidden /> : null}
            {status.label}
          </Badge>
        </span>
      </td>
      <td className="px-3 py-2 align-top">
        {editable ? (
          <select
            className={control}
            aria-label={`Type, ${name}`}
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
          <span className="inline-flex h-9 items-center text-fg-muted">—</span>
        )}
      </td>
      <td className="px-3 py-2 align-top">
        {!editable ? (
          <span className="inline-flex h-9 items-center text-fg-muted">—</span>
        ) : row.kind === "transfer" ? (
          <select
            id={counterpartFieldId(index)}
            className={control}
            aria-label={`Compte lié, ${name}`}
            value={row.counterpartAccountId}
            disabled={locked}
            aria-invalid={(showErrors && missingCounterpart(row)) || undefined}
            onChange={(e) => {
              if (e.target.value) lastCounterpart.current = e.target.value;
              onUpdate(index, { counterpartAccountId: e.target.value });
            }}
          >
            {accountOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <select
            className={control}
            aria-label={`Catégorie, ${name}`}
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
