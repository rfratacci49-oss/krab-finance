"use client";

import { useTRPC } from "@krab/api-client";
import { Button, SegmentedControl, SelectField, Sheet, TextField, useToast } from "@krab/ui-web";
import { type EXPORT_FORMATS, exportInput } from "@krab/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { type FormEvent, useState } from "react";
import { API_URL } from "@/lib/env";
import { errorMessage, fieldErrors } from "@/lib/errors";
import { currentMonth, formatMonth, monthBounds } from "@/lib/format";

type ExportFormat = (typeof EXPORT_FORMATS)[number];
type Preset = "shown-month" | "this-month" | "last-month" | "this-year" | "last-year" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "this-month", label: "Ce mois-ci" },
  { value: "last-month", label: "Mois dernier" },
  { value: "this-year", label: "Cette année" },
  { value: "last-year", label: "L'année dernière" },
  { value: "custom", label: "Personnalisée" },
];

const FORMAT_OPTIONS: { value: ExportFormat; label: string }[] = [
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "csv", label: "CSV" },
];

const pad = (n: number) => String(n).padStart(2, "0");
/** Date locale AAAA-MM-JJ (toISOString passerait en UTC, donc parfois la veille). */
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Bornes (incluses) d'un préréglage de période, calculées en heure locale. */
function presetRange(preset: Exclude<Preset, "custom">, shownMonth?: string, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case "shown-month":
      return monthBounds(shownMonth ?? currentMonth());
    case "this-month":
      return { from: isoLocal(new Date(y, m, 1, 12)), to: isoLocal(new Date(y, m + 1, 0, 12)) };
    case "last-month":
      return { from: isoLocal(new Date(y, m - 1, 1, 12)), to: isoLocal(new Date(y, m, 0, 12)) };
    case "this-year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case "last-year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  }
}

/** « novembre 2026 » */
const monthLabel = (month: string) => formatMonth(month).toLocaleLowerCase("fr-FR");

/** Nom du fichier, même motif que l'en-tête Content-Disposition de l'API (non exposé en CORS). */
const exportFilename = (from: string, to: string, format: ExportFormat) =>
  `krab-finance-operations-${from}-au-${to}.${format}`;

/** Téléchargement via un lien `blob:` temporaire (compatible CSP stricte), révoqué juste après. */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Message lisible pour une réponse d'erreur de l'API d'export (`{ code, message }`). */
async function responseError(res: Response): Promise<string> {
  if (res.status === 401) return "Ta session a expiré. Reconnecte-toi.";
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body.message === "string" && body.message) return body.message;
  } catch {
    /* corps non JSON : message générique ci-dessous */
  }
  if (res.status === 429) return "Trop de requêtes. Patiente quelques secondes.";
  return "L'export a échoué. Réessaie.";
}

/**
 * Export Excel / CSV des opérations d'une période (pièce jointe générée par l'API).
 * Le formulaire n'est monté que lorsque le panneau est ouvert : chaque ouverture repart des
 * valeurs par défaut (mois et compte affichés dans la vue, s'il y en a).
 */
export function ExportDialog({
  open,
  onClose,
  defaultAccountId,
  defaultMonth,
}: {
  open: boolean;
  onClose: () => void;
  defaultAccountId?: string;
  /** Mois affiché (AAAA-MM) : proposé par défaut s'il n'est pas le mois courant. */
  defaultMonth?: string;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Exporter les opérations"
      description="Un fichier à ouvrir dans Excel, LibreOffice ou Numbers."
    >
      {open ? (
        <ExportForm
          defaultAccountId={defaultAccountId}
          defaultMonth={defaultMonth}
          onDone={onClose}
        />
      ) : null}
    </Sheet>
  );
}

function ExportForm({
  defaultAccountId,
  defaultMonth,
  onDone,
}: {
  defaultAccountId?: string;
  defaultMonth?: string;
  onDone: () => void;
}) {
  const trpc = useTRPC();
  const toast = useToast();
  const accounts = useQuery(trpc.account.list.queryOptions());

  // Mois affiché dans la vue : préréglage dédié, sauf s'il s'agit du mois courant (« Ce mois-ci »).
  const shownMonth = defaultMonth && defaultMonth !== currentMonth() ? defaultMonth : undefined;
  const presets = shownMonth
    ? [
        { value: "shown-month" as const, label: `Mois affiché (${monthLabel(shownMonth)})` },
        ...PRESETS,
      ]
    : PRESETS;
  const range = (p: Exclude<Preset, "custom">) => presetRange(p, shownMonth);
  const [initialPreset] = useState<Exclude<Preset, "custom">>(
    shownMonth ? "shown-month" : "this-month",
  );
  const initial = range(initialPreset);
  const [preset, setPreset] = useState<Preset>(initialPreset);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [accountId, setAccountId] = useState(defaultAccountId ?? "");
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const download = useMutation({
    mutationFn: async (input: {
      format: ExportFormat;
      from: string;
      to: string;
      accountId?: string;
    }) => {
      const q = new URLSearchParams({ format: input.format, from: input.from, to: input.to });
      if (input.accountId) q.set("accountId", input.accountId);
      const res = await fetch(`${API_URL}/export/operations?${q.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error(await responseError(res));
      downloadBlob(await res.blob(), exportFilename(input.from, input.to, input.format));
    },
    onSuccess: () => {
      toast({ message: "Export téléchargé", tone: "success" });
      onDone();
    },
  });

  function choosePreset(value: Preset) {
    setPreset(value);
    setErrors({});
    if (value !== "custom") {
      const bounds = range(value);
      setFrom(bounds.from);
      setTo(bounds.to);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const period = preset === "custom" ? { from, to } : range(preset);
    const parsed = exportInput.safeParse({
      format,
      ...period,
      accountId: accountId || undefined,
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    download.mutate(parsed.data);
  }

  // Une erreur de période sur un préréglage ne peut pas être corrigée champ par champ.
  const periodError = preset !== "custom" ? (errors.from ?? errors.to) : undefined;
  const generalError =
    errors.format ??
    errors.accountId ??
    periodError ??
    (download.error ? errorMessage(download.error) : undefined);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      <SelectField
        label="Période"
        value={preset}
        onChange={(e) => choosePreset(e.target.value as Preset)}
        options={presets}
        data-autofocus
      />
      {preset === "custom" ? (
        <div className="grid grid-cols-2 gap-3">
          <TextField
            label="Du"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            error={errors.from}
            required
          />
          <TextField
            label="Au"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            error={errors.to}
            required
          />
        </div>
      ) : null}

      <SelectField
        label="Compte"
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
        disabled={accounts.isPending}
        aria-describedby={accounts.error ? "export-accounts-hint" : undefined}
        options={[
          { value: "", label: accounts.isPending ? "Chargement…" : "Tous les comptes" },
          ...(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name })),
        ]}
      />
      {accounts.error ? (
        // Non bloquant : l'export de tous les comptes reste possible.
        <p id="export-accounts-hint" className="-mt-3 text-xs text-fg-muted">
          Liste des comptes indisponible : l&apos;export portera sur tous tes comptes.
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <SegmentedControl
          label="Format"
          value={format}
          onChange={setFormat}
          options={FORMAT_OPTIONS}
          describedBy="export-format-hint"
        />
        <p id="export-format-hint" className="text-xs text-fg-muted">
          {format === "xlsx" && accountId
            ? "Excel : les opérations de ce compte et tes comptes, en deux onglets."
            : format === "xlsx"
              ? "Excel : tes opérations, une synthèse par mois et tes comptes, en trois onglets."
              : "CSV : tes opérations seules, prêtes à ouvrir dans Excel."}
        </p>
      </div>

      {generalError ? (
        <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger" role="alert">
          {generalError}
        </p>
      ) : null}

      <Button type="submit" loading={download.isPending} className="self-start">
        <Download className="size-4" aria-hidden /> Télécharger
      </Button>
    </form>
  );
}
