"use client";

import { useTRPC, useTRPCClient } from "@krab/api-client";
import {
  type BankRow,
  type ColumnMapping,
  detectDelimiter,
  guessMapping,
  importKeys,
  parseCsv,
} from "@krab/domain";
import { Button, Card, ConfirmDialog, ProgressBar, SelectField, cn } from "@krab/ui-web";
import { IMPORT_BATCH_MAX, IMPORT_PREVIEW_MAX } from "@krab/validation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, FileUp, Info, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type DragEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FormReferences } from "@/components/form-references";
import { ColumnsStep, type CsvTable } from "@/components/import-columns";
import {
  FIRST_PAGE,
  MORE,
  type ReviewRow,
  ReviewTable,
  counterpartFieldId,
  importRecap,
  isSelected,
  missingCounterpart,
} from "@/components/import-review";
import { categoryOptions } from "@/lib/categories";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatMonth } from "@/lib/format";
import type { Account, Category, Outputs } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";
import { PageHeader } from "../../page-header";

/** Taille maximale du fichier lu (5 Mo). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Attente par défaut après un refus pour trop de requêtes (Retry-After illisible). */
const DEFAULT_RETRY_MS = 10_000;

type Step = "file" | "columns" | "review" | "done";
const STEPS: { id: Exclude<Step, "done">; label: string }[] = [
  { id: "file", label: "Fichier et compte" },
  { id: "columns", label: "Colonnes" },
  { id: "review", label: "Vérification" },
];

interface Source {
  fileName: string;
  /** Tableau lu une seule fois à l'ouverture du fichier (jamais relu ensuite). */
  table: CsvTable;
  guessed: ColumnMapping | null;
}

type PreviewInput = { key: string; date: string; amount: bigint; label: string };
type PreviewResult = Outputs["bankImport"]["preview"][number];

/** Aperçu en cours : reprise au lot échoué. */
interface PreviewJob {
  id: number;
  accountId: string;
  input: PreviewInput[];
  batches: PreviewInput[][];
  results: PreviewResult[];
  next: number;
  /** Opérations déjà rapprochées par un lot précédent (rapprochement un pour un). */
  seen: Set<string>;
  lines: number[];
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

interface Totals {
  created: number;
  confirmed: number;
  skipped: number;
  /** Date de la dernière opération enregistrée (lien vers son mois). */
  lastDate: string | null;
}

/** Échec d'un appel : message affiché et attente imposée avant de réessayer (429). */
interface Failure {
  id: number;
  message: string;
  delayMs: number;
}

interface ImportRun extends Totals {
  batches: CommitRow[][];
  /** Lots déjà enregistrés (on reprend au suivant en cas d'erreur). */
  done: number;
  /** Clés des lignes dont l'échéance a été validée entre-temps (ni créées ni validées). */
  conflicts: string[];
  /** Doublons probables laissés de côté. */
  duplicatesLeft: number;
  failure: Failure | null;
  running: boolean;
}

const chunk = <T,>(items: readonly T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const maxDate = (a: string | null, b: string) => (a && a > b ? a : b);

/** Empreinte SHA-256 hexadécimale (64 caractères minuscules) : la clé brute n'est jamais envoyée. */
async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Un même rapprochement ne sert qu'une fois sur tout le relevé : les suivants redeviennent « new ». */
function dedupeMatches(results: readonly PreviewResult[], seen: Set<string>): PreviewResult[] {
  return results.map((r) => {
    if (!r.match) return r;
    if (seen.has(r.match.id)) return { ...r, status: "new", match: null };
    seen.add(r.match.id);
    return r;
  });
}

/** Attente demandée par l'API après un refus pour trop de requêtes ; null sinon. */
function retryDelay(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const e = error as Error & {
    data?: { code?: string } | null;
    meta?: { response?: Response };
  };
  const response = e.meta?.response;
  if (e.data?.code !== "TOO_MANY_REQUESTS" && response?.status !== 429) return null;
  // L'en-tête n'est lisible que s'il est exposé (CORS) : sinon, attente par défaut.
  const seconds = Number(response?.headers?.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 300) * 1000 : DEFAULT_RETRY_MS;
}

let failureId = 0;
function toFailure(error: unknown, fallback: string, describe = (m: string) => m): Failure {
  const delay = retryDelay(error);
  return {
    id: ++failureId,
    message:
      delay !== null
        ? "Trop de requêtes : patiente quelques secondes avant de réessayer."
        : describe(errorMessage(error, fallback)),
    delayMs: delay ?? 0,
  };
}

/** « Ligne 3 du lot : … » → « « CB BOULANGERIE » du 5 nov. 2026 : … » */
const describeBatchError = (batch: readonly CommitRow[]) => (message: string) => {
  const m = /^Ligne (\d+) du lot : ([\s\S]*)$/.exec(message);
  const row = m ? batch[Number(m[1]) - 1] : undefined;
  return row ? `« ${row.label} » du ${formatDate(row.date)} : ${m![2]}` : message;
};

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
  // Lecture unique : le tableau est conservé tel quel pour les étapes suivantes.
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
  const trpcClient = useTRPCClient();
  const invalidate = useInvalidateFinance();
  const router = useRouter();
  const params = useSearchParams();

  const [step, setStep] = useState<Step>("file");
  const [accountId, setAccountId] = useState(() => {
    const requested = params.get("accountId");
    if (requested && accounts.some((a) => a.id === requested)) return requested;
    return accounts.length === 1 ? accounts[0]!.id : "";
  });
  const [accountError, setAccountError] = useState<string>();
  const [source, setSource] = useState<Source | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [previewProgress, setPreviewProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [previewFailure, setPreviewFailure] = useState<Failure | null>(null);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  /** L'utilisateur a modifié la vérification (type, catégorie, cases…). */
  const [dirty, setDirty] = useState(false);
  const [visible, setVisible] = useState(FIRST_PAGE);
  const [showErrors, setShowErrors] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ index: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Totaux d'un import interrompu par des échéances validées entre-temps. */
  const [carried, setCarried] = useState<Totals | null>(null);
  const [run, setRun] = useState<ImportRun | null>(null);
  const [confirmAction, setConfirm] = useState<"leave" | "back" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Identifie l'analyse en cours : une analyse abandonnée (retour, autre fichier) est ignorée. */
  const previewRun = useRef(0);
  const job = useRef<PreviewJob | null>(null);

  // À chaque étape, le focus va sur son titre (lecteurs d'écran, clavier).
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  // Après une tentative d'import incomplète : défilement et focus sur la première liste à remplir.
  useEffect(() => {
    if (!focusRequest) return;
    const field = document.getElementById(counterpartFieldId(focusRequest.index));
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
  }, [focusRequest]);

  // Quitter la page pendant l'import (ou avec des choix non enregistrés) : demande du navigateur.
  const guarded = !!run?.running || (step === "review" && dirty);
  useEffect(() => {
    if (!guarded) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [guarded]);

  const account = accounts.find((a) => a.id === accountId);
  const selected = useMemo(() => rows.filter(isSelected), [rows]);
  const missing = useMemo(() => rows.filter(missingCounterpart).length, [rows]);
  const recap = useMemo(() => importRecap(rows), [rows]);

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

  /** Tout le relevé en un appel (2 000 lignes au plus par appel au-delà). */
  async function startPreview(extracted: BankRow[]) {
    const id = ++previewRun.current;
    setPreviewFailure(null);
    setPreviewProgress({ done: 0, total: extracted.length });
    let keys: string[];
    try {
      keys = await Promise.all(importKeys(extracted).map(sha256Hex));
    } catch (e) {
      if (previewRun.current === id) {
        setPreviewProgress(null);
        setPreviewFailure(toFailure(e, "Impossible de préparer les opérations. Réessaie."));
      }
      return;
    }
    if (previewRun.current !== id) return;
    const input = extracted.map((r, i) => ({
      key: keys[i]!,
      date: r.date,
      amount: r.amount,
      label: r.label,
    }));
    job.current = {
      id,
      accountId,
      input,
      batches: chunk(input, IMPORT_PREVIEW_MAX),
      results: [],
      next: 0,
      seen: new Set(),
      lines: extracted.map((r) => r.line),
    };
    await continuePreview(job.current);
  }

  async function continuePreview(j: PreviewJob) {
    setPreviewFailure(null);
    setPreviewProgress({ done: j.results.length, total: j.input.length });
    try {
      while (j.next < j.batches.length) {
        const res = await trpcClient.bankImport.preview.mutate({
          accountId: j.accountId,
          rows: j.batches[j.next]!,
        });
        if (previewRun.current !== j.id) return;
        j.results.push(...dedupeMatches(res, j.seen));
        j.next++;
        setPreviewProgress({ done: j.results.length, total: j.input.length });
      }
    } catch (e) {
      if (previewRun.current === j.id) {
        setPreviewProgress(null);
        setPreviewFailure(toFailure(e, "Impossible d'analyser les opérations. Réessaie."));
      }
      return;
    }
    if (previewRun.current !== j.id) return;
    showReview(j);
  }

  function retryPreview() {
    const j = job.current;
    if (!j) return;
    j.id = ++previewRun.current;
    void continuePreview(j);
  }

  function showReview(j: PreviewJob) {
    const usable = (kind: "expense" | "income", catId: string | null) =>
      !!catId && categoryOptions(categories, kind).some((o) => o.value === catId);
    const others = new Set(accounts.filter((a) => a.id !== j.accountId).map((a) => a.id));
    const byKey = new Map(j.results.map((r) => [r.key, r]));
    setRows(
      j.input.map((r, i) => {
        const p = byKey.get(r.key);
        const status = p?.status ?? "new";
        const counterpart = p?.suggestedCounterpartAccountId ?? "";
        const fallback = r.amount < 0n ? "expense" : "income";
        let kind = p?.suggestedKind ?? fallback;
        if (kind === "transfer" && others.size === 0) kind = fallback;
        const catId = p?.suggestedCategoryId ?? null;
        return {
          ...r,
          line: j.lines[i]!,
          status,
          match: p?.match ?? null,
          checked: status === "new" || status === "planned",
          kind,
          categoryId:
            kind !== "transfer" && usable(kind === "income" ? "income" : "expense", catId)
              ? catId!
              : "",
          counterpartAccountId: kind === "transfer" && others.has(counterpart) ? counterpart : "",
        };
      }),
    );
    setDirty(false);
    setVisible(FIRST_PAGE);
    setShowErrors(false);
    setNotice(null);
    setCarried(null);
    setRun(null);
    setPreviewProgress(null);
    setStep("review");
  }

  const changeRows = useCallback((update: (rows: ReviewRow[]) => ReviewRow[]) => {
    setRows(update);
    setDirty(true);
  }, []);

  async function runImport(current: ImportRun) {
    let state: ImportRun = { ...current, running: true, failure: null };
    setRun(state);
    for (let i = state.done; i < state.batches.length; i++) {
      const batch = state.batches[i]!;
      try {
        const res = await trpcClient.bankImport.commit.mutate({ accountId, rows: batch });
        const conflicts = new Set(res.conflicts);
        state = {
          ...state,
          done: i + 1,
          created: state.created + res.created,
          confirmed: state.confirmed + res.confirmed,
          skipped: state.skipped + res.skipped,
          conflicts: [...state.conflicts, ...res.conflicts],
          lastDate: batch
            .filter((r) => !conflicts.has(r.key))
            .reduce<string | null>((d, r) => maxDate(d, r.date), state.lastDate),
        };
        setRun(state);
      } catch (e) {
        state = {
          ...state,
          running: false,
          failure: toFailure(e, "L'import a échoué.", describeBatchError(batch)),
        };
        setRun(state);
        // Les lots précédents sont enregistrés : soldes et listes à rafraîchir.
        if (state.done > 0) void invalidate();
        return;
      }
    }
    void invalidate();
    if (state.conflicts.length) {
      await reviewConflicts(state);
      return;
    }
    setRun({ ...state, running: false });
    setStep("done");
  }

  /**
   * Échéances validées entre-temps (autre appareil, autre onglet) : leurs lignes reviennent à la
   * vérification avec un nouvel aperçu (elles ressortent en doublon probable) ; les autres lignes
   * envoyées sont marquées déjà importées.
   */
  async function reviewConflicts(state: ImportRun) {
    const conflictKeys = new Set(state.conflicts);
    const sent = state.batches.flat();
    const sentKeys = new Set(sent.map((r) => r.key));
    const input = sent
      .filter((r) => conflictKeys.has(r.key))
      .map(({ key, date, amount, label }) => ({ key, date, amount, label }));
    let byKey: Map<string, PreviewResult> | null = null;
    try {
      const seen = new Set<string>();
      const results: PreviewResult[] = [];
      for (const batch of chunk(input, IMPORT_PREVIEW_MAX)) {
        const res = await trpcClient.bankImport.preview.mutate({ accountId, rows: batch });
        results.push(...dedupeMatches(res, seen));
      }
      byKey = new Map(results.map((r) => [r.key, r]));
    } catch {
      byKey = null;
    }
    setRows((rs) =>
      rs.map((r) => {
        if (!sentKeys.has(r.key)) return r;
        if (!conflictKeys.has(r.key)) return { ...r, status: "imported", match: null };
        const p = byKey?.get(r.key);
        if (!p) return { ...r, status: "new", match: null, checked: false };
        return {
          ...r,
          status: p.status,
          match: p.match,
          checked: p.status === "new" || p.status === "planned",
        };
      }),
    );
    const n = conflictKeys.size;
    setCarried({
      created: state.created,
      confirmed: state.confirmed,
      skipped: state.skipped,
      lastDate: state.lastDate,
    });
    setRun(null);
    setShowErrors(false);
    setNotice(
      `${plural(n, "échéance avait été validée", "échéances avaient été validées")} entre-temps : vérifie ${n > 1 ? "ces lignes" : "cette ligne"}.` +
        (state.created || state.confirmed
          ? ` Le reste est enregistré (${plural(state.created + state.confirmed, "opération", "opérations")}).`
          : ""),
    );
  }

  function startImport() {
    if (!selected.length) return;
    const firstMissing = rows.findIndex(missingCounterpart);
    if (firstMissing >= 0) {
      setShowErrors(true);
      setVisible((v) => Math.max(v, firstMissing + 1));
      setFocusRequest({ index: firstMissing });
      return;
    }
    setNotice(null);
    void runImport({
      batches: chunk(selected.map(toCommitRow), IMPORT_BATCH_MAX),
      done: 0,
      created: carried?.created ?? 0,
      confirmed: carried?.confirmed ?? 0,
      skipped: carried?.skipped ?? 0,
      lastDate: carried?.lastDate ?? null,
      conflicts: [],
      duplicatesLeft: rows.filter((r) => r.status === "duplicate" && !r.checked).length,
      failure: null,
      running: true,
    });
  }

  function restart() {
    previewRun.current++;
    job.current = null;
    setSource(null);
    setRows([]);
    setDirty(false);
    setMapping(null);
    setRun(null);
    setCarried(null);
    setNotice(null);
    setPreviewFailure(null);
    setPreviewProgress(null);
    setFileError(undefined);
    setStep("file");
  }

  function backToColumns() {
    setDirty(false);
    setStep("columns");
  }

  function onLeave(e: MouseEvent<HTMLAnchorElement>) {
    if (step === "review" && dirty) {
      e.preventDefault();
      setConfirm("leave");
    }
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
  const doneMonth = run?.lastDate?.slice(0, 7);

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
            {accounts.length ? (
              <SelectField
                label="Compte de destination"
                value={accountId}
                error={accountError}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  setAccountError(undefined);
                }}
                options={[
                  { value: "", label: "Choisis un compte" },
                  ...accounts.map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium">Compte de destination</p>
                <p className="text-sm text-fg-muted">
                  Aucun compte pour l&apos;instant.{" "}
                  <Link href="/comptes" className="font-medium text-primary hover:underline">
                    Crée d&apos;abord un compte
                  </Link>{" "}
                  pour y importer ton relevé.
                </p>
              </div>
            )}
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
                <p className="text-sm text-danger">{fileError}</p>
              ) : source ? (
                <p className="flex items-center gap-2 text-sm">
                  <CircleCheck className="size-4 text-income" aria-hidden />
                  Fichier prêt : {source.fileName}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end border-t border-border pt-4">
              <Button
                type="button"
                onClick={goToColumns}
                disabled={reading || accounts.length === 0}
              >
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
                setPreviewFailure(null);
                setStep("file");
              }}
              onContinue={(extracted, chosen) => {
                setMapping(chosen);
                void startPreview(extracted);
              }}
            />
            <div aria-live="polite" className="text-sm">
              {previewProgress ? (
                <p className="text-fg-muted">
                  Recherche des doublons : {previewProgress.done} / {previewProgress.total}{" "}
                  opérations
                </p>
              ) : previewFailure ? (
                <div className="flex flex-col items-start gap-2 text-danger">
                  <p>{previewFailure.message}</p>
                  {job.current ? (
                    <RetryButton
                      key={previewFailure.id}
                      delayMs={previewFailure.delayMs}
                      onRetry={retryPreview}
                    />
                  ) : null}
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
            showErrors={showErrors}
            visible={visible}
            notice={notice}
            recap={recap}
            onShowMore={() => setVisible((v) => v + MORE)}
            onChange={changeRows}
            onBack={() => (dirty ? setConfirm("back") : backToColumns())}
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
                run.duplicatesLeft
                  ? plural(
                      run.duplicatesLeft,
                      "doublon probable non importé",
                      "doublons probables non importés",
                    )
                  : null,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                href={
                  doneMonth
                    ? `/transactions?month=${doneMonth}&accountId=${encodeURIComponent(accountId)}`
                    : "/transactions"
                }
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-fg transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {doneMonth
                  ? `Voir les transactions de ${formatMonth(doneMonth).toLocaleLowerCase("fr-FR")}`
                  : "Voir les transactions"}
              </Link>
              <Button type="button" variant="secondary" onClick={restart}>
                Importer un autre relevé
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      {step !== "done" && !run?.running ? (
        <Link
          href="/transactions"
          onClick={onLeave}
          className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden /> Retour aux transactions
        </Link>
      ) : null}

      <ConfirmDialog
        open={confirmAction !== null}
        title="Abandonner cet import ?"
        description="Tes choix de type et de catégorie seront perdus."
        confirmLabel="Abandonner"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirm(null);
          if (action === "leave") {
            setDirty(false);
            router.push("/transactions");
          } else if (action === "back") {
            backToColumns();
          }
        }}
      />
    </div>
  );
}

/** « Réessayer », désactivé pendant l'attente imposée par l'API (429, Retry-After). */
function RetryButton({ delayMs, onRetry }: { delayMs: number; onRetry: () => void }) {
  const [left, setLeft] = useState(Math.ceil(delayMs / 1000));
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <Button
      type="button"
      variant="secondary"
      className="h-11 md:h-9"
      disabled={left > 0}
      onClick={onRetry}
    >
      <RotateCcw className="size-4" aria-hidden />
      {left > 0 ? `Réessayer (dans ${left} s)` : "Réessayer"}
    </Button>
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
  showErrors,
  visible,
  notice,
  recap,
  onShowMore,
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
  showErrors: boolean;
  visible: number;
  notice: string | null;
  recap: string | null;
  onShowMore: () => void;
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
      {notice ? (
        <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>{notice}</span>
        </p>
      ) : null}

      <ReviewTable
        rows={rows}
        accountId={accountId}
        accounts={accounts}
        categories={categories}
        locked={locked}
        showErrors={showErrors}
        visible={visible}
        onShowMore={onShowMore}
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
        ) : run?.failure ? (
          <div className="flex flex-col items-start gap-2 text-danger">
            <p>
              {run.failure.message}{" "}
              {run.done > 0 ? `${sent} opérations sur ${total} ont déjà été enregistrées. ` : ""}
              Tu peux réessayer : rien ne sera importé deux fois.
            </p>
            <RetryButton key={run.failure.id} delayMs={run.failure.delayMs} onRetry={onRetry} />
          </div>
        ) : showErrors && missing ? (
          <p className="text-danger">
            Choisis l&apos;autre compte pour{" "}
            {missing > 1 ? `les ${missing} transferts cochés` : "le transfert coché"}.
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        {recap && !run?.failure ? <p className="text-sm font-medium">{recap}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" onClick={onBack} disabled={locked}>
            Retour
          </Button>
          {run?.failure ? null : (
            <Button
              type="button"
              onClick={onImport}
              loading={run?.running}
              disabled={locked || selectedCount === 0}
            >
              Importer {selectedCount} opération{selectedCount > 1 ? "s" : ""}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
