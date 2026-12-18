"use client";

import { useTRPC } from "@krab/api-client";
import {
  type BankRow,
  type ColumnMapping,
  detectDelimiter,
  guessMapping,
  importKeys,
  parseCsv,
} from "@krab/domain";
import { Button, Card, ProgressBar, SelectField, cn } from "@krab/ui-web";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, FileUp, RotateCcw } from "lucide-react";
import Link from "next/link";
import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormReferences } from "@/components/form-references";
import { ColumnsStep, type CsvTable } from "@/components/import-columns";
import {
  type ReviewRow,
  ReviewTable,
  isSelected,
  missingCounterpart,
} from "@/components/import-review";
import { categoryOptions } from "@/lib/categories";
import { errorMessage } from "@/lib/errors";
import type { Account, Category } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";
import { PageHeader } from "../../page-header";

/** Taille maximale du fichier lu (5 Mo). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Lignes par appel à l'API (borne côté serveur). */
const BATCH = 200;

type Step = "file" | "columns" | "review" | "done";
const STEPS: { id: Exclude<Step, "done">; label: string }[] = [
  { id: "file", label: "Fichier et compte" },
  { id: "columns", label: "Colonnes" },
  { id: "review", label: "Vérification" },
];

interface Source {
  fileName: string;
  table: CsvTable;
  guessed: ColumnMapping | null;
}

type CommitRow = {
  key: string;
  date: string;
  amount: bigint;
  label: string;
  kind: "expense" | "income" | "refund" | "transfer";
  categoryId?: string | null;
  counterpartAccountId?: string | null;
  plannedId?: string | null;
};

interface ImportRun {
  batches: CommitRow[][];
  /** Lots déjà enregistrés (on reprend au suivant en cas d'erreur). */
  done: number;
  created: number;
  confirmed: number;
  skipped: number;
  error: unknown;
  running: boolean;
}

const chunk = <T,>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** UTF-8 strict, sinon Windows-1252 (exports des banques françaises) ; sans BOM. */
function decode(buffer: ArrayBuffer) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("windows-1252").decode(buffer);
  }
  return text.replace(/^\uFEFF/, "");
}

/** Lit le fichier dans le navigateur ; il n'est jamais envoyé. Renvoie un message d'erreur sinon. */
async function readStatement(file: File): Promise<Source | string> {
  if (file.size > MAX_FILE_BYTES) {
    return "Ce fichier dépasse 5 Mo. Exporte une période plus courte depuis ta banque.";
  }
  if (file.size === 0) return "Ce fichier est vide.";
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer.slice(0, 512));
  if ((head[0] === 0x50 && head[1] === 0x4b) || head.includes(0)) {
    return "Ce fichier n'est pas un CSV (c'est peut-être un classeur Excel ou un PDF). Exporte le relevé au format CSV.";
  }
  const text = decode(buffer);
  const table = parseCsv(text, detectDelimiter(text));
  if (table.filter((r) => r.filter((f) => f !== "").length >= 2).length < 2) {
    return "Aucun tableau lisible dans ce fichier. Vérifie qu'il s'agit bien d'un export CSV de ton relevé.";
  }
  return { fileName: file.name, table, guessed: guessMapping(table) };
}

function toCommitRow(r: ReviewRow): CommitRow {
  const base = { key: r.key, date: r.date, amount: r.amount, label: r.label };
  if (r.status === "planned" && r.match) {
    return { ...base, kind: r.amount < 0n ? "expense" : "income", plannedId: r.match.id };
  }
  if (r.kind === "transfer") {
    return { ...base, kind: "transfer", counterpartAccountId: r.counterpartAccountId };
  }
  return { ...base, kind: r.kind, categoryId: r.categoryId || null };
}

export function ImportView() {
  const trpc = useTRPC();
  const accounts = useQuery(trpc.account.list.queryOptions());
  const categories = useQuery(trpc.category.list.queryOptions());

  return (
    <>
      <PageHeader
        title="Importer un relevé"
        description="Ajoute les opérations d'un relevé bancaire au format CSV."
      />
      <FormReferences queries={[accounts, categories]} what="les comptes et catégories">
        <ImportFlow accounts={accounts.data ?? []} categories={categories.data ?? []} />
      </FormReferences>
    </>
  );
}

function ImportFlow({
  accounts,
  categories,
}: {
  accounts: readonly Account[];
  categories: readonly Category[];
}) {
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const preview = useMutation(trpc.bankImport.preview.mutationOptions());
  const commit = useMutation(trpc.bankImport.commit.mutationOptions());

  const [step, setStep] = useState<Step>("file");
  const [accountId, setAccountId] = useState(accounts.length === 1 ? accounts[0]!.id : "");
  const [accountError, setAccountError] = useState<string>();
  const [source, setSource] = useState<Source | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [bankRows, setBankRows] = useState<BankRow[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [previewProgress, setPreviewProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [run, setRun] = useState<ImportRun | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Identifie l'analyse en cours : une analyse abandonnée (retour, autre fichier) est ignorée. */
  const previewRun = useRef(0);

  // À chaque étape, le focus va sur son titre (lecteurs d'écran, clavier).
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const account = accounts.find((a) => a.id === accountId);
  const selected = useMemo(() => rows.filter(isSelected), [rows]);
  const missing = useMemo(() => rows.filter(missingCounterpart).length, [rows]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setFileError(undefined);
    try {
      const result = await readStatement(file);
      if (typeof result === "string") {
        setSource(null);
        setFileError(result);
      } else {
        setSource(result);
        setMapping(null);
      }
    } catch {
      setSource(null);
      setFileError("Impossible de lire ce fichier. Réessaie ou choisis un autre fichier.");
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void onFile(e.dataTransfer.files[0]);
  }

  function goToColumns() {
    if (!accountId) {
      setAccountError("Choisis le compte de destination.");
      return;
    }
    if (!source) {
      setFileError("Choisis le fichier du relevé.");
      return;
    }
    setStep("columns");
  }

  async function runPreview(extracted: BankRow[]) {
    const id = ++previewRun.current;
    setBankRows(extracted);
    setPreviewError(null);
    const keys = importKeys(extracted);
    const input = extracted.map((r, i) => ({
      key: keys[i]!,
      date: r.date,
      amount: r.amount,
      label: r.label,
    }));
    const batches = chunk(input, BATCH);
    setPreviewProgress({ done: 0, total: input.length });
    const results: Awaited<ReturnType<typeof preview.mutateAsync>> = [];
    try {
      for (const batch of batches) {
        const res = await preview.mutateAsync({ accountId, rows: batch });
        if (previewRun.current !== id) return;
        results.push(...res);
        setPreviewProgress({ done: results.length, total: input.length });
      }
    } catch (e) {
      if (previewRun.current === id) {
        setPreviewError(e);
        setPreviewProgress(null);
      }
      return;
    }
    const usable = (kind: "expense" | "income", catId: string | null) =>
      !!catId && categoryOptions(categories, kind).some((o) => o.value === catId);
    const byKey = new Map(results.map((r) => [r.key, r]));
    setRows(
      input.map((r, i) => {
        const p = byKey.get(r.key);
        const status = p?.status ?? "new";
        const kind = p?.suggestedKind ?? (r.amount < 0n ? "expense" : "income");
        const catId = p?.suggestedCategoryId ?? null;
        return {
          ...r,
          line: extracted[i]!.line,
          status,
          match: p?.match ?? null,
          checked: status === "new" || status === "planned",
          kind,
          categoryId: usable(kind === "income" ? "income" : "expense", catId) ? catId! : "",
          counterpartAccountId: "",
        };
      }),
    );
    setPreviewProgress(null);
    setRun(null);
    setStep("review");
  }

  const changeRows = useCallback(
    (update: (rows: ReviewRow[]) => ReviewRow[]) => setRows(update),
    [],
  );

  async function runImport(current: ImportRun) {
    let state: ImportRun = { ...current, running: true, error: null };
    setRun(state);
    for (let i = state.done; i < state.batches.length; i++) {
      try {
        const res = await commit.mutateAsync({ accountId, rows: state.batches[i]! });
        state = {
          ...state,
          done: i + 1,
          created: state.created + res.created,
          confirmed: state.confirmed + res.confirmed,
          skipped: state.skipped + res.skipped,
        };
        setRun(state);
      } catch (e) {
        state = { ...state, running: false, error: e };
        setRun(state);
        // Les lots précédents sont enregistrés : soldes et listes à rafraîchir.
        if (state.done > 0) void invalidate();
        return;
      }
    }
    setRun({ ...state, running: false });
    void invalidate();
    setStep("done");
  }

  function startImport() {
    if (!selected.length || missing) return;
    void runImport({
      batches: chunk(selected.map(toCommitRow), BATCH),
      done: 0,
      created: 0,
      confirmed: 0,
      skipped: 0,
      error: null,
      running: true,
    });
  }

  function restart() {
    previewRun.current++;
    setSource(null);
    setRows([]);
    setBankRows([]);
    setMapping(null);
    setRun(null);
    setPreviewError(null);
    setPreviewProgress(null);
    setFileError(undefined);
    setStep("file");
  }

  const stepIndex = step === "done" ? STEPS.length : STEPS.findIndex((s) => s.id === step);
  const title =
    step === "file"
      ? "Choisis le compte et le fichier"
      : step === "columns"
        ? "Vérifie les colonnes"
        : step === "review"
          ? "Vérifie les opérations"
          : "Import terminé";

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Étapes de l'import">
        <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              aria-current={s.id === step ? "step" : undefined}
              className={cn(
                "flex items-center gap-2",
                s.id === step ? "font-medium text-fg" : "text-fg-muted",
              )}
            >
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full border text-xs",
                  i < stepIndex
                    ? "border-primary bg-primary text-primary-fg"
                    : s.id === step
                      ? "border-primary text-primary"
                      : "border-border",
                )}
                aria-hidden
              >
                {i + 1}
              </span>
              {s.label}
              {i < stepIndex ? <span className="sr-only"> (terminée)</span> : null}
            </li>
          ))}
        </ol>
      </nav>

      <Card className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">
            {title}
          </h2>
          {step !== "file" && account && source ? (
            <p className="text-sm text-fg-muted">
              {source.fileName} · vers le compte {account.name}
            </p>
          ) : null}
        </div>

        {step === "file" ? (
          <div className="flex flex-col gap-5">
            <SelectField
              label="Compte de destination"
              value={accountId}
              error={accountError}
              onChange={(e) => {
                setAccountId(e.target.value);
                setAccountError(undefined);
              }}
              options={[
                {
                  value: "",
                  label: accounts.length
                    ? "Choisis un compte"
                    : "Aucun compte : crée-en un d'abord",
                },
                ...accounts.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition",
                dragging ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <FileUp className="size-8 text-fg-muted" aria-hidden />
              <p className="text-sm font-medium">Dépose ici le fichier du relevé</p>
              <p className="text-xs text-fg-muted">ou</p>
              <Button
                type="button"
                variant="secondary"
                loading={reading}
                onClick={() => inputRef.current?.click()}
              >
                Choisir un fichier
              </Button>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                className="sr-only"
                tabIndex={-1}
                aria-label="Fichier du relevé"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <p className="max-w-md text-xs text-fg-muted">
                Exporte le relevé depuis l&apos;espace client de ta banque, au format CSV. Le
                fichier est lu sur ton ordinateur : il n&apos;est ni envoyé ni conservé.
              </p>
            </div>
            <div aria-live="polite">
              {fileError ? (
                <p className="text-sm text-danger" role="alert">
                  {fileError}
                </p>
              ) : source ? (
                <p className="flex items-center gap-2 text-sm">
                  <CircleCheck className="size-4 text-income" aria-hidden />
                  Fichier prêt : {source.fileName}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end border-t border-border pt-4">
              <Button type="button" onClick={goToColumns} disabled={reading}>
                Continuer
              </Button>
            </div>
          </div>
        ) : null}

        {step === "columns" && source ? (
          <>
            <ColumnsStep
              table={source.table}
              guessed={source.guessed}
              initial={mapping}
              busy={!!previewProgress}
              onBack={() => {
                previewRun.current++;
                setPreviewProgress(null);
                setStep("file");
              }}
              onContinue={(extracted, chosen) => {
                setMapping(chosen);
                void runPreview(extracted);
              }}
            />
            <div aria-live="polite" className="text-sm">
              {previewProgress ? (
                <p className="text-fg-muted">
                  Recherche des doublons : {previewProgress.done} / {previewProgress.total}{" "}
                  opérations
                </p>
              ) : previewError ? (
                <div role="alert" className="flex flex-col items-start gap-2 text-danger">
                  <p>
                    {errorMessage(previewError, "Impossible d'analyser les opérations. Réessaie.")}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9"
                    onClick={() => void runPreview(bankRows)}
                  >
                    <RotateCcw className="size-4" aria-hidden /> Réessayer
                  </Button>
                </div>
              ) : null}
            </div>
          </>
        ) : null}

        {step === "review" ? (
          <ReviewStep
            rows={rows}
            accountId={accountId}
            accounts={accounts}
            categories={categories}
            run={run}
            selectedCount={selected.length}
            missing={missing}
            onChange={changeRows}
            onBack={() => setStep("columns")}
            onImport={startImport}
            onRetry={() => run && void runImport(run)}
          />
        ) : null}

        {step === "done" && run ? (
          <div className="flex flex-col items-start gap-4">
            <p className="flex items-center gap-2 text-base font-medium" role="status">
              <CircleCheck className="size-5 text-income" aria-hidden />
              {[
                `${plural(run.created, "opération créée", "opérations créées")}`,
                run.confirmed
                  ? plural(run.confirmed, "échéance validée", "échéances validées")
                  : null,
                run.skipped
                  ? plural(run.skipped, "déjà importée ignorée", "déjà importées ignorées")
                  : null,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/transactions"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-fg transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Voir les transactions
              </Link>
              <Button type="button" variant="secondary" onClick={restart}>
                Importer un autre relevé
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {step !== "done" ? (
        <Link
          href="/transactions"
          className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden /> Retour aux transactions
        </Link>
      ) : null}
    </div>
  );
}

function ReviewStep({
  rows,
  accountId,
  accounts,
  categories,
  run,
  selectedCount,
  missing,
  onChange,
  onBack,
  onImport,
  onRetry,
}: {
  rows: ReviewRow[];
  accountId: string;
  accounts: readonly Account[];
  categories: readonly Category[];
  run: ImportRun | null;
  selectedCount: number;
  missing: number;
  onChange: (update: (rows: ReviewRow[]) => ReviewRow[]) => void;
  onBack: () => void;
  onImport: () => void;
  onRetry: () => void;
}) {
  const total = run ? run.batches.reduce((n, b) => n + b.length, 0) : 0;
  const sent = run ? run.batches.slice(0, run.done).reduce((n, b) => n + b.length, 0) : 0;
  const locked = !!run;

  return (
    <div className="flex flex-col gap-6">
      <ReviewTable
        rows={rows}
        accountId={accountId}
        accounts={accounts}
        categories={categories}
        locked={locked}
        onChange={onChange}
      />

      <div aria-live="polite" className="flex flex-col gap-2 text-sm">
        {run?.running ? (
          <>
            <p>
              Import en cours : {sent} / {total} opérations (lot {run.done + 1} sur{" "}
              {run.batches.length})
            </p>
            <ProgressBar
              label="Progression de l'import"
              percent={total ? (sent / total) * 100 : 0}
            />
          </>
        ) : run?.error ? (
          <div role="alert" className="flex flex-col items-start gap-2 text-danger">
            <p>
              {errorMessage(run.error, "L'import a échoué.")}{" "}
              {run.done > 0 ? `${sent} opérations sur ${total} ont déjà été enregistrées. ` : ""}
              Tu peux réessayer : rien ne sera importé deux fois.
            </p>
            <Button type="button" variant="secondary" className="h-9" onClick={onRetry}>
              <RotateCcw className="size-4" aria-hidden /> Réessayer
            </Button>
          </div>
        ) : missing ? (
          <p className="text-danger" role="alert">
            Choisis l&apos;autre compte pour{" "}
            {missing > 1 ? `les ${missing} transferts` : "le transfert"} coché
            {missing > 1 ? "s" : ""}.
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" onClick={onBack} disabled={locked}>
          Retour
        </Button>
        {run?.error ? null : (
          <Button
            type="button"
            onClick={onImport}
            loading={run?.running}
            disabled={locked || selectedCount === 0 || missing > 0}
          >
            Importer {selectedCount} opération{selectedCount > 1 ? "s" : ""}
          </Button>
        )}
      </div>
    </div>
  );
}
