"use client";

import {
  type BankRow,
  type BankRowError,
  type ColumnMapping,
  DATE_FORMATS,
  type DateFormat,
  extractRows,
} from "@krab/domain";
import { Button, SegmentedControl, SelectField, cn } from "@krab/ui-web";
import { Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDate, signedMoney } from "@/lib/format";

/** Tableau brut lu dans le fichier (lignes × cellules). */
export type CsvTable = string[][];

export const DATE_FORMAT_LABELS: Record<DateFormat, string> = {
  "DD/MM/YYYY": "JJ/MM/AAAA (31/12/2026)",
  "DD/MM/YY": "JJ/MM/AA (31/12/26)",
  "YYYY-MM-DD": "AAAA-MM-JJ (2026-12-31)",
  "MM/DD/YYYY": "MM/JJ/AAAA (12/31/2026)",
};

/** Lignes parcourues pour choisir la ligne d'en-tête (comme `guessMapping`). */
const HEADER_SCAN = 40;
const SAMPLE_ROWS = 5;
const ERRORS_SHOWN = 20;

const isFilled = (r: readonly string[]) => r.some((f) => f !== "");
const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Colonnes par défaut quand la détection automatique a échoué. */
function defaultMapping(table: CsvTable): ColumnMapping {
  const headerRow = table.findIndex(isFilled);
  const last = Math.max(0, ...table.slice(0, HEADER_SCAN).map((r) => r.length)) - 1;
  return {
    headerRow: headerRow >= 0 ? headerRow : -1,
    date: 0,
    dateFormat: "DD/MM/YYYY",
    label: Math.min(1, Math.max(0, last)),
    label2: -1,
    amount: Math.min(2, Math.max(0, last)),
    debit: -1,
    credit: -1,
  };
}

function mappingProblem(m: ColumnMapping): string | null {
  if (m.date < 0) return "Choisis la colonne Date.";
  if (m.label < 0) return "Choisis la colonne Libellé.";
  if (m.amount < 0 && (m.debit < 0 || m.credit < 0))
    return "Choisis la colonne Montant, ou les colonnes Débit et Crédit.";
  if (m.amount < 0 && m.debit === m.credit)
    return "Les colonnes Débit et Crédit doivent être différentes.";
  return null;
}

export interface ColumnsStepProps {
  table: CsvTable;
  /** Résultat de `guessMapping` (null : choix manuel). */
  guessed: ColumnMapping | null;
  /** Colonnes choisies lors d'un précédent passage (retour depuis la vérification). */
  initial?: ColumnMapping | null;
  busy: boolean;
  onBack: () => void;
  onContinue: (rows: BankRow[], mapping: ColumnMapping) => void;
}

/**
 * Étape 2 : colonnes du relevé. Si la détection a réussi, un résumé permet de passer
 * directement ; « Modifier » (ou l'échec de la détection) ouvre le choix manuel.
 */
export function ColumnsStep({
  table,
  guessed,
  initial,
  busy,
  onBack,
  onContinue,
}: ColumnsStepProps) {
  const [mapping, setMapping] = useState<ColumnMapping>(
    () => initial ?? guessed ?? defaultMapping(table),
  );
  const [editing, setEditing] = useState(!guessed);
  const problem = mappingProblem(mapping);

  const extracted = useMemo<{ rows: BankRow[]; errors: BankRowError[] }>(
    () => (problem ? { rows: [], errors: [] } : extractRows(table, mapping)),
    [table, mapping, problem],
  );

  const header = mapping.headerRow >= 0 ? (table[mapping.headerRow] ?? []) : null;
  const sample = useMemo(() => {
    const out: string[][] = [];
    for (let i = mapping.headerRow + 1; i < table.length && out.length < SAMPLE_ROWS; i++) {
      if (isFilled(table[i]!)) out.push(table[i]!);
    }
    return out;
  }, [table, mapping.headerRow]);
  const columnCount = useMemo(
    () => Math.max(1, header?.length ?? 0, ...sample.map((r) => r.length)),
    [header, sample],
  );

  const columnName = (i: number) => {
    const h = header?.[i]?.trim();
    return h ? `« ${truncate(h, 30)} »` : `Colonne ${i + 1}`;
  };
  const columnOptions = Array.from({ length: columnCount }, (_, i) => {
    const h = header?.[i]?.trim();
    const example = sample[0]?.[i]?.trim();
    const detail = h || (example ? `ex. ${example}` : "");
    return {
      value: String(i),
      label: `Colonne ${i + 1}${detail ? ` : ${truncate(detail, 40)}` : ""}`,
    };
  });
  const optionalColumns = [{ value: "-1", label: "Aucune" }, ...columnOptions];
  const headerOptions = [
    { value: "-1", label: "Pas de ligne d'en-tête" },
    ...table.slice(0, HEADER_SCAN).flatMap((r, i) =>
      isFilled(r)
        ? [
            {
              value: String(i),
              label: `Ligne ${i + 1} : ${truncate(r.filter(Boolean).slice(0, 4).join(" · "), 60)}`,
            },
          ]
        : [],
    ),
  ];

  const set = (patch: Partial<ColumnMapping>) => setMapping((m) => ({ ...m, ...patch }));
  const num = (v: string) => Number(v);
  const split = mapping.amount < 0;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="import-sample-title" className="flex flex-col gap-2">
        <h3 id="import-sample-title" className="text-sm font-medium">
          Début du tableau détecté
        </h3>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{`Les ${SAMPLE_ROWS} premières lignes du relevé`}</caption>
            <thead className="bg-surface-muted text-xs text-fg-muted">
              <tr>
                {Array.from({ length: columnCount }, (_, i) => (
                  <th key={i} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                    {header?.[i]?.trim() || `Colonne ${i + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sample.map((r, ri) => (
                <tr key={ri}>
                  {Array.from({ length: columnCount }, (_, i) => (
                    <td key={i} className="max-w-64 truncate px-3 py-2 whitespace-nowrap">
                      {r[i] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editing ? (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium">Choix des colonnes</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Ligne d'en-tête"
              className="sm:col-span-2"
              value={String(mapping.headerRow)}
              onChange={(e) => set({ headerRow: num(e.target.value) })}
              options={headerOptions}
            />
            <SelectField
              label="Colonne Date"
              value={String(mapping.date)}
              onChange={(e) => set({ date: num(e.target.value) })}
              options={columnOptions}
            />
            <SelectField
              label="Format de date"
              value={mapping.dateFormat}
              onChange={(e) => set({ dateFormat: e.target.value as DateFormat })}
              options={DATE_FORMATS.map((f) => ({ value: f, label: DATE_FORMAT_LABELS[f] }))}
            />
            <SelectField
              label="Colonne Libellé"
              value={String(mapping.label)}
              onChange={(e) => set({ label: num(e.target.value) })}
              options={columnOptions}
            />
            <div className="flex flex-col gap-1.5">
              <SelectField
                label="Libellé complémentaire (facultatif)"
                value={String(mapping.label2)}
                onChange={(e) => set({ label2: num(e.target.value) })}
                options={optionalColumns}
                aria-describedby="import-label2-hint"
              />
              <p id="import-label2-hint" className="text-xs text-fg-muted">
                Peut contenir des références bancaires : elles sont masquées.
              </p>
            </div>
          </div>
          <SegmentedControl
            label="Montants"
            value={split ? "split" : "single"}
            onChange={(v) => {
              const fallback = Math.min(2, columnCount - 1);
              if (v === "single") {
                set({
                  amount: mapping.debit >= 0 ? mapping.debit : fallback,
                  debit: -1,
                  credit: -1,
                });
              } else {
                const debit = mapping.amount >= 0 ? mapping.amount : fallback;
                set({ amount: -1, debit, credit: Math.min(columnCount - 1, debit + 1) });
              }
            }}
            options={[
              { value: "single", label: "Une colonne Montant" },
              { value: "split", label: "Colonnes Débit et Crédit" },
            ]}
          />
          {split ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Colonne Débit"
                value={String(mapping.debit)}
                onChange={(e) => set({ debit: num(e.target.value) })}
                options={columnOptions}
              />
              <SelectField
                label="Colonne Crédit"
                value={String(mapping.credit)}
                onChange={(e) => set({ credit: num(e.target.value) })}
                options={columnOptions}
              />
            </div>
          ) : (
            <SelectField
              label="Colonne Montant"
              value={String(mapping.amount)}
              onChange={(e) => set({ amount: num(e.target.value) })}
              options={columnOptions}
            />
          )}
        </fieldset>
      ) : (
        <section
          aria-labelledby="import-detected-title"
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface-muted p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="import-detected-title" className="text-sm font-medium">
              Colonnes détectées
            </h3>
            <Button
              type="button"
              variant="ghost"
              className="h-8 px-2.5 text-xs"
              onClick={() => setEditing(true)}
            >
              <Pencil className="size-3.5" aria-hidden /> Modifier
            </Button>
          </div>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-fg-muted">Date</dt>
            <dd>
              {columnName(mapping.date)}, format {DATE_FORMAT_LABELS[mapping.dateFormat]}
            </dd>
            <dt className="text-fg-muted">Libellé</dt>
            <dd>
              {columnName(mapping.label)}
              {mapping.label2 >= 0 ? ` + ${columnName(mapping.label2)}` : ""}
            </dd>
            {split ? (
              <>
                <dt className="text-fg-muted">Débit / Crédit</dt>
                <dd>
                  {columnName(mapping.debit)} / {columnName(mapping.credit)}
                </dd>
              </>
            ) : (
              <>
                <dt className="text-fg-muted">Montant</dt>
                <dd>{columnName(mapping.amount)}</dd>
              </>
            )}
          </dl>
        </section>
      )}

      <section aria-labelledby="import-read-title" className="flex flex-col gap-2">
        <h3 id="import-read-title" className="text-sm font-medium">
          Lecture
        </h3>
        {problem ? (
          <p className="text-sm text-danger" role="alert">
            {problem}
          </p>
        ) : (
          <>
            <p className="text-sm" aria-live="polite">
              {extracted.rows.length === 0
                ? "Aucune opération lue avec ces colonnes."
                : `${extracted.rows.length} opération${extracted.rows.length > 1 ? "s" : ""} lue${extracted.rows.length > 1 ? "s" : ""}`}
              {extracted.errors.length
                ? `, ${extracted.errors.length} ligne${extracted.errors.length > 1 ? "s" : ""} ignorée${extracted.errors.length > 1 ? "s" : ""}`
                : ""}
              .
            </p>
            {extracted.rows.length ? (
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {extracted.rows.slice(0, SAMPLE_ROWS).map((r) => (
                  <li key={r.line} className="flex items-center gap-3 px-3 py-2">
                    <span className="w-24 shrink-0 text-fg-muted">{formatDate(r.date)}</span>
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    <span
                      className={cn(
                        "shrink-0 font-medium tabular-nums",
                        r.amount < 0n ? "text-expense" : "text-income",
                      )}
                    >
                      {signedMoney(r.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {extracted.errors.length ? (
              <div className="rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
                <p className="font-medium">Lignes ignorées</p>
                <ul className="mt-1 list-disc pl-5 text-fg-muted">
                  {extracted.errors.slice(0, ERRORS_SHOWN).map((e) => (
                    <li key={e.line}>
                      Ligne {e.line} : {e.reason}
                    </li>
                  ))}
                </ul>
                {extracted.errors.length > ERRORS_SHOWN ? (
                  <p className="mt-1 text-fg-muted">
                    … et {extracted.errors.length - ERRORS_SHOWN} autres.
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>

      <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" onClick={onBack} disabled={busy}>
          Retour
        </Button>
        <Button
          type="button"
          loading={busy}
          disabled={!!problem || extracted.rows.length === 0}
          onClick={() => onContinue(extracted.rows, mapping)}
        >
          Continuer
        </Button>
      </div>
    </div>
  );
}
