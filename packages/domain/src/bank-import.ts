/**
 * Lecture des relevés bancaires CSV (import, phase 6). Fonctions pures, partagées par le client
 * Web (lecture du fichier dans le navigateur : le fichier n'est jamais envoyé ni stocké) et l'API.
 *
 * Couvre les exports des banques françaises : séparateur `;` `,` tabulation ou `|`, lignes d'en-tête avant le tableau, dates JJ/MM/AAAA (et variantes), montants
 * « 1 234,56 » ou colonnes Débit / Crédit séparées. Montants en centimes, jamais de flottant.
 * Le décodage du fichier (UTF-8 ou Windows-1252) est fait par le client avec `TextDecoder`.
 */
import type { Cents } from "./money";
import type { IsoDate } from "./period";

/** Montant maximal accepté (identique à la validation de saisie : 999 999 999,99). */
const MAX_IMPORT_CENTS = 99_999_999_999n;

// ── CSV ───────────────────────────────────────────────────────────────────────────────────────

export type Delimiter = ";" | "," | "\t" | "|";
const DELIMITERS: readonly Delimiter[] = [";", ",", "\t", "|"];

/** Découpe un CSV (RFC 4180 : guillemets, guillemets doublés, sauts de ligne dans un champ). */
export function parseCsv(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  /** Le champ en cours n'a encore reçu que des espaces (un guillemet y ouvre une citation). */
  let blank = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && blank) {
      quoted = true;
      blank = false;
      field = "";
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      blank = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      blank = true;
    } else {
      field += ch;
      if (ch !== " " && ch !== "\t") blank = false;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((f) => f.trim()));
}

/** Séparateur le plus régulier sur les premières lignes (même nombre de colonnes, au moins 3). */
export function detectDelimiter(text: string): Delimiter {
  const sample = text
    .split(/\r\n|\n|\r/)
    .slice(0, 40)
    .join("\n");
  let best: Delimiter = ";";
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = parseCsv(sample, d)
      .filter((r) => r.some((f) => f !== ""))
      .map((r) => r.length);
    if (!counts.length) continue;
    const freq = new Map<number, number>();
    for (const c of counts) if (c >= 3) freq.set(c, (freq.get(c) ?? 0) + 1);
    const top = Math.max(0, ...freq.values());
    if (top > bestScore) {
      best = d;
      bestScore = top;
    }
  }
  return best;
}

// ── Dates ─────────────────────────────────────────────────────────────────────────────────────

export type DateFormat = "DD/MM/YYYY" | "DD/MM/YY" | "YYYY-MM-DD" | "MM/DD/YYYY";
export const DATE_FORMATS: readonly DateFormat[] = [
  "DD/MM/YYYY",
  "DD/MM/YY",
  "YYYY-MM-DD",
  "MM/DD/YYYY",
];

function isoIfValid(y: number, m: number, d: number): IsoDate | null {
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > last) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Date d'un relevé au format indiqué (séparateur / - ou .) ; null si invalide. */
export function parseBankDate(value: string, format: DateFormat): IsoDate | null {
  const v = value.trim().replace(/[T\s].*$/, ""); // « 2026-01-05T00:00 » ou « 05/01/2026 00:00 »
  if (format === "YYYY-MM-DD") {
    const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v);
    return m ? isoIfValid(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  }
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(v);
  if (!m) return null;
  const [a, b, yRaw] = [Number(m[1]), Number(m[2]), m[3]!];
  if ((format === "DD/MM/YY") !== (yRaw.length === 2)) return null;
  // Années à 2 chiffres : 00-69 → 2000-2069, 70-99 → 1970-1999.
  const y = yRaw.length === 2 ? (Number(yRaw) < 70 ? 2000 : 1900) + Number(yRaw) : Number(yRaw);
  return format === "MM/DD/YYYY" ? isoIfValid(y, a, b) : isoIfValid(y, b, a);
}

/** Format qui lit toutes les valeurs (JJ/MM d'abord, l'usage français) ; null si aucun. */
export function detectDateFormat(values: readonly string[]): DateFormat | null {
  const filled = values.filter((v) => v.trim() !== "");
  if (!filled.length) return null;
  return DATE_FORMATS.find((f) => filled.every((v) => parseBankDate(v, f) !== null)) ?? null;
}

// ── Montants ──────────────────────────────────────────────────────────────────────────────────

/**
 * Montant d'un relevé en centimes ; null si illisible. Accepte « -1 234,56 », « 1.234,56 »,
 * « 1,234.56 », « +12,50 € », « 12,50- », « (12,50) », « 12 » ; au plus 2 décimales.
 * Un séparateur suivi de 3 chiffres exactement est un séparateur de milliers.
 */
export function parseBankAmount(value: string): Cents | null {
  let v = value
    .trim()
    .replace(/[\s\u00a0\u202f']/g, "")
    .replace(/^(EUR|€)|(EUR|€)$/gi, "")
    .replace(/\u2212/g, "-");
  if (!v || v.length > 24) return null;
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
    if (/^[+-]|[+-]$/.test(v)) return null; // « (-12,50) » : signe ambigu
  }
  if (/^[+-]/.test(v)) {
    negative = negative !== (v[0] === "-");
    v = v.slice(1);
  } else if (/[+-]$/.test(v)) {
    negative = negative !== v.endsWith("-");
    v = v.slice(0, -1);
  }
  if (!/^\d[\d.,]*$/.test(v)) return null;
  const lastSep = Math.max(v.lastIndexOf(","), v.lastIndexOf("."));
  let units = v;
  let decimals = "";
  if (lastSep >= 0) {
    const after = v.slice(lastSep + 1);
    if (after.length === 1 || after.length === 2) {
      decimals = after;
      units = v.slice(0, lastSep);
    } else if (after.length !== 3) {
      return null; // « 12, » ou plus de 3 chiffres après le dernier séparateur
    }
    // 3 chiffres : séparateur de milliers (« 1 234 » écrit « 1.234 » ou « 1,234 »).
  }
  // Ce qui reste : chiffres et séparateurs de milliers réguliers (groupes de 3).
  // Un groupe de milliers ne commence jamais par 0 (« 0,123 » : 3 décimales, refusé).
  if (!/^[1-9]\d{0,2}([.,]\d{3})*$|^\d+$/.test(units)) return null;
  const cents = BigInt(units.replace(/[.,]/g, "")) * 100n + BigInt(decimals.padEnd(2, "0") || "0");
  if (cents > MAX_IMPORT_CENTS) return null;
  return negative ? -cents : cents;
}

// ── Colonnes ──────────────────────────────────────────────────────────────────────────────────

export interface ColumnMapping {
  /** Index de la ligne d'en-tête dans le fichier ; -1 sans en-tête. */
  headerRow: number;
  date: number;
  dateFormat: DateFormat;
  label: number;
  /** Second libellé concaténé au premier (« Informations complémentaires »…) ; -1 sinon. */
  label2: number;
  /** Colonne de montant signé ; -1 si Débit / Crédit séparés. */
  amount: number;
  debit: number;
  credit: number;
}

const normalizeHeader = (h: string) =>
  h
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function findColumn(
  headers: readonly string[],
  patterns: readonly RegExp[],
  exclude: number[] = [],
) {
  for (const p of patterns) {
    const i = headers.findIndex((h, idx) => !exclude.includes(idx) && p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * Devine la ligne d'en-tête et les colonnes. Renvoie null si le fichier ne ressemble pas à un
 * relevé (l'utilisateur choisit alors les colonnes à la main).
 */
export function guessMapping(rows: readonly (readonly string[])[]): ColumnMapping | null {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const headers = rows[r]!.map(normalizeHeader);
    const date = findColumn(headers, [
      /^date( d)? ?(operation|comptable|de l operation)$/,
      /^date$/,
      /^date(?! de valeur| valeur)/,
    ]);
    if (date < 0) continue;
    const amount = findColumn(headers, [/^montant/, /^amount/, /^somme/]);
    const debit = findColumn(headers, [/^debit/]);
    const credit = findColumn(headers, [/^credit/]);
    if (amount < 0 && (debit < 0 || credit < 0)) continue;
    const label = findColumn(headers, [
      /^libelle( simplifie| operation| de l operation)?$/,
      /^libelle/,
      /^(description|intitule|detail|nature|operation)/,
    ]);
    if (label < 0) continue;
    const body = rows.slice(r + 1).filter((x) => x.some((f) => f !== ""));
    const dateFormat = detectDateFormat(body.slice(0, 200).map((x) => x[date] ?? ""));
    if (!dateFormat) continue;
    return {
      headerRow: r,
      date,
      dateFormat,
      label,
      // Jamais automatique : ces colonnes contiennent souvent IBAN, références de mandat, etc.
      label2: -1,
      amount: amount >= 0 ? amount : -1,
      debit: amount >= 0 ? -1 : debit,
      credit: amount >= 0 ? -1 : credit,
    };
  }
  return null;
}

// ── Lignes ────────────────────────────────────────────────────────────────────────────────────

export interface BankRow {
  /** Numéro de ligne dans le fichier (à partir de 1), pour les messages. */
  line: number;
  date: IsoDate;
  label: string;
  amount: Cents;
}

export interface BankRowError {
  line: number;
  reason: string;
}

export const LABEL_MAX = 140;

/** Retire les caractères de contrôle et invisibles, et réduit les espaces. */
export const cleanLabel = (s: string) =>
  s
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Masque les identifiants bancaires d'un libellé (minimisation : rien d'inutile n'est stocké) :
 * IBAN → « IBAN ****1234 », numéros de carte (13 à 19 chiffres) → « ****1234 », valeurs des
 * références RUM, ICS, MANDAT et REF → « *** ».
 */
export function redactBankLabel(label: string): string {
  return label
    .replace(/\b(RUM|ICS|MANDAT|REF)\b(\s*[:.]?\s*)[A-Z0-9][A-Z0-9-]{3,}/gi, "$1$2***")
    .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/gi, (m) =>
      /\d{6}/.test(m.replace(/ /g, "")) ? `IBAN ****${m.replace(/ /g, "").slice(-4)}` : m,
    )
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => `****${m.replace(/[ -]/g, "").slice(-4)}`);
}

const BALANCE_LINE = /^(ancien |nouveau )?solde\b|^total\b/;

/** Lignes du relevé d'après les colonnes ; les lignes vides ou de total sont ignorées. */
export function extractRows(rows: readonly (readonly string[])[], m: ColumnMapping) {
  const out: BankRow[] = [];
  const errors: BankRowError[] = [];
  for (let i = m.headerRow + 1; i < rows.length; i++) {
    const r = rows[i]!;
    if (!r.some((f) => f !== "")) continue;
    const line = i + 1;
    const rawDate = r[m.date] ?? "";
    if (rawDate === "") continue; // ligne de solde ou de total sans date
    const date = parseBankDate(rawDate, m.dateFormat);
    if (!date) {
      errors.push({ line, reason: `Date illisible : « ${rawDate.slice(0, 30)} »` });
      continue;
    }
    let amount: Cents | null;
    if (m.amount >= 0) {
      amount = parseBankAmount(r[m.amount] ?? "");
    } else {
      const d = (r[m.debit] ?? "").trim();
      const c = (r[m.credit] ?? "").trim();
      const dv = d ? parseBankAmount(d) : 0n;
      const cv = c ? parseBankAmount(c) : 0n;
      amount = dv === null || cv === null ? null : (cv < 0n ? -cv : cv) - (dv < 0n ? -dv : dv);
    }
    if (amount === null) {
      errors.push({ line, reason: "Montant illisible" });
      continue;
    }
    if (amount === 0n) {
      errors.push({ line, reason: "Montant nul" });
      continue;
    }
    const label = redactBankLabel(
      cleanLabel(
        [r[m.label] ?? "", m.label2 >= 0 ? (r[m.label2] ?? "") : ""].filter(Boolean).join(" "),
      ),
    ).slice(0, LABEL_MAX);
    if (BALANCE_LINE.test(normalizeHeader(label))) {
      errors.push({ line, reason: "Ligne de solde ignorée" });
      continue;
    }
    out.push({ line, date, label: label || "Opération importée", amount });
  }
  return { rows: out, errors };
}

// ── Dédoublonnage et rapprochement ────────────────────────────────────────────────────────────

/**
 * Clé d'import stable d'une ligne : date, montant, libellé, et rang parmi les lignes identiques du
 * même fichier (deux cafés identiques le même jour restent deux opérations). Réimporter le même
 * relevé, ou un relevé qui le chevauche, redonne les mêmes clés.
 */
export function importKeys(rows: readonly Pick<BankRow, "date" | "amount" | "label">[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = `${r.date}|${r.amount}|${cleanLabel(r.label).toUpperCase()}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}

/**
 * Libellé réduit à ses mots, pour retrouver la catégorie d'un marchand d'une fois sur l'autre :
 * majuscules sans accents, sans les mots contenant des chiffres (dates, numéros de carte,
 * références), sans ponctuation. « CB CARREFOUR 12/01 4589 » → « CB CARREFOUR ».
 */
export function labelSignature(label: string): string {
  return label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !/\d/.test(w))
    .join(" ");
}
