/**
 * Récurrences : sous-ensemble de RFC 5545 (RRULE) analysé et sérialisé par nos soins.
 *
 * - `FREQ=WEEKLY|MONTHLY|YEARLY`, `INTERVAL` (défaut 1, 1..99) ;
 * - `BYMONTHDAY` (MONTHLY seulement) : 1..31 ou -1 (dernier jour). Un jour absent du mois
 *   (31 en avril, 30 en février…) tombe le dernier jour du mois (écart assumé à la RFC, qui l'ignore) ;
 * - `BYDAY` (WEEKLY seulement) : MO..SU, sans préfixe numérique ;
 * - sans BYMONTHDAY / BYDAY, le jour (et pour YEARLY le mois) est celui de `dtstart` ;
 *   un 29 février annuel tombe le 28 les années non bissextiles.
 *
 * Écart volontaire à la RFC : `dtstart` n'est une occurrence que s'il respecte la règle.
 * Semaines du lundi au dimanche (WKST=MO). L'INTERVAL compte à partir de la période de `dtstart`.
 * Dates calendaires ISO « AAAA-MM-JJ », sans fuseau.
 */
import type { IsoDate } from "./period";

export const RECURRENCE_FREQUENCIES = ["WEEKLY", "MONTHLY", "YEARLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];
export const RECURRENCE_WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type Weekday = (typeof RECURRENCE_WEEKDAYS)[number];
export const MAX_RECURRENCE_INTERVAL = 99;

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  /** ≥ 1 */
  interval: number;
  /** MONTHLY : 1..31, ou -1 pour le dernier jour du mois. */
  byMonthDay?: number;
  /** WEEKLY : jours de la semaine (triés, sans doublon après normalisation). */
  byDay?: Weekday[];
}

export class RecurrenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecurrenceError";
  }
}

// ── Dates calendaires ───────────────────────────────────────────────────────
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

interface Ymd {
  y: number;
  m: number; // 1..12
  d: number;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function parseIso(date: IsoDate): Ymd {
  const m = ISO_DATE.exec(date);
  if (!m) throw new RangeError(`Date invalide : ${date}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo))
    throw new RangeError(`Date invalide : ${date}`);
  return { y, m: mo, d };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const fmtYmd = (y: number, m: number, d: number): IsoDate => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

/** Nombre de jours depuis le 1970-01-01 (calendrier grégorien proleptique). */
function toDayNumber({ y, m, d }: Ymd): number {
  const dt = new Date(0);
  dt.setUTCFullYear(y, m - 1, d);
  return Math.round(dt.getTime() / DAY_MS);
}

function fromDayNumber(n: number): IsoDate {
  const dt = new Date(n * DAY_MS);
  return fmtYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Date décalée de `days` jours (positif ou négatif). */
export function addDays(date: IsoDate, days: number): IsoDate {
  return fromDayNumber(toDayNumber(parseIso(date)) + days);
}

/** Nombre de jours de `from` à `to` (négatif si `to` précède `from`). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return toDayNumber(parseIso(to)) - toDayNumber(parseIso(from));
}

/** Dernier jour du mois de `date`. */
export function endOfMonth(date: IsoDate): IsoDate {
  const { y, m } = parseIso(date);
  return fmtYmd(y, m, daysInMonth(y, m));
}

/** Indice du jour de la semaine, 0 = lundi … 6 = dimanche (1970-01-01 était un jeudi). */
const weekdayIndex = (dayNumber: number) => (((dayNumber + 3) % 7) + 7) % 7;
/** Numéro de semaine (lundi → dimanche) ; la semaine 0 commence le lundi 1969-12-29. */
const weekNumber = (dayNumber: number) => Math.floor((dayNumber + 3) / 7);

// ── Analyse / sérialisation ─────────────────────────────────────────────────
/** Vérifie et normalise une règle (BYDAY trié et dédoublonné, INTERVAL entier). */
export function normalizeRule(rule: RecurrenceRule): RecurrenceRule {
  if (!RECURRENCE_FREQUENCIES.includes(rule.freq))
    throw new RecurrenceError("Fréquence non prise en charge");
  const interval = rule.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > MAX_RECURRENCE_INTERVAL)
    throw new RecurrenceError(`Intervalle invalide (1 à ${MAX_RECURRENCE_INTERVAL})`);
  const out: RecurrenceRule = { freq: rule.freq, interval };
  if (rule.byMonthDay !== undefined) {
    if (rule.freq !== "MONTHLY")
      throw new RecurrenceError("Le jour du mois ne s'applique qu'à une règle mensuelle");
    const d = rule.byMonthDay;
    if (!Number.isInteger(d) || !(d === -1 || (d >= 1 && d <= 31)))
      throw new RecurrenceError("Jour du mois invalide (1 à 31, ou dernier jour)");
    out.byMonthDay = d;
  }
  if (rule.byDay !== undefined) {
    if (rule.freq !== "WEEKLY")
      throw new RecurrenceError(
        "Les jours de la semaine ne s'appliquent qu'à une règle hebdomadaire",
      );
    if (rule.byDay.length === 0) throw new RecurrenceError("Choisis au moins un jour");
    for (const d of rule.byDay)
      if (!RECURRENCE_WEEKDAYS.includes(d)) throw new RecurrenceError(`Jour invalide : ${d}`);
    out.byDay = RECURRENCE_WEEKDAYS.filter((d) => rule.byDay!.includes(d));
  }
  return out;
}

/** « FREQ=MONTHLY;BYMONTHDAY=5 » → règle. Préfixe « RRULE: » toléré ; ordre des parties libre. */
export function parseRule(text: string): RecurrenceRule {
  const body = text.trim().replace(/^RRULE:/i, "");
  if (!body || body.length > 200) throw new RecurrenceError("Règle de récurrence invalide");
  const parts = new Map<string, string>();
  for (const part of body.split(";")) {
    const [key, value, ...rest] = part.split("=");
    if (!key || value === undefined || rest.length)
      throw new RecurrenceError(`Partie invalide : ${part}`);
    const k = key.toUpperCase();
    if (parts.has(k)) throw new RecurrenceError(`Partie en double : ${k}`);
    parts.set(k, value.toUpperCase());
  }
  for (const k of parts.keys())
    if (!["FREQ", "INTERVAL", "BYMONTHDAY", "BYDAY"].includes(k))
      throw new RecurrenceError(`Partie non prise en charge : ${k}`);
  const freq = parts.get("FREQ");
  if (!freq) throw new RecurrenceError("FREQ manquant");
  const int = (s: string) => {
    if (!/^-?\d{1,3}$/.test(s)) throw new RecurrenceError(`Nombre invalide : ${s}`);
    return Number(s);
  };
  const rule: RecurrenceRule = {
    freq: freq as RecurrenceFrequency,
    interval: parts.has("INTERVAL") ? int(parts.get("INTERVAL")!) : 1,
  };
  if (parts.has("BYMONTHDAY")) rule.byMonthDay = int(parts.get("BYMONTHDAY")!);
  if (parts.has("BYDAY")) rule.byDay = parts.get("BYDAY")!.split(",") as Weekday[];
  return normalizeRule(rule);
}

/** Forme canonique : FREQ, INTERVAL (si ≠ 1), BYMONTHDAY, BYDAY. */
export function formatRule(rule: RecurrenceRule): string {
  const r = normalizeRule(rule);
  const parts = [`FREQ=${r.freq}`];
  if (r.interval !== 1) parts.push(`INTERVAL=${r.interval}`);
  if (r.byMonthDay !== undefined) parts.push(`BYMONTHDAY=${r.byMonthDay}`);
  if (r.byDay) parts.push(`BYDAY=${r.byDay.join(",")}`);
  return parts.join(";");
}

// ── Occurrences ─────────────────────────────────────────────────────────────
/** Occurrences croissantes ≥ max(dtstart, from), sans fin. Chaque période en produit au moins une. */
function* iterate(rule: RecurrenceRule, dtstart: IsoDate, from: IsoDate): Generator<number> {
  const r = normalizeRule(rule);
  const start = parseIso(dtstart);
  const startN = toDayNumber(start);
  const lowN = Math.max(startN, toDayNumber(parseIso(from)));
  const low = parseIso(fromDayNumber(lowN));
  /** Premier indice de période ≥ `target` aligné sur l'intervalle depuis `origin`. */
  const align = (origin: number, target: number) =>
    origin + Math.ceil(Math.max(0, target - origin) / r.interval) * r.interval;

  if (r.freq === "WEEKLY") {
    const days = (r.byDay ?? [RECURRENCE_WEEKDAYS[weekdayIndex(startN)]!]).map((d) =>
      RECURRENCE_WEEKDAYS.indexOf(d),
    );
    for (let w = align(weekNumber(startN), weekNumber(lowN)); ; w += r.interval) {
      const monday = w * 7 - 3;
      for (const i of days) if (monday + i >= lowN) yield monday + i;
    }
  } else if (r.freq === "MONTHLY") {
    const origin = start.y * 12 + start.m - 1;
    for (let idx = align(origin, low.y * 12 + low.m - 1); ; idx += r.interval) {
      const y = Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      const dim = daysInMonth(y, m);
      const want = r.byMonthDay ?? start.d;
      const n = toDayNumber({ y, m, d: want === -1 ? dim : Math.min(want, dim) });
      if (n >= lowN) yield n;
    }
  } else {
    for (let y = align(start.y, low.y); ; y += r.interval) {
      const n = toDayNumber({ y, m: start.m, d: Math.min(start.d, daysInMonth(y, start.m)) });
      if (n >= lowN) yield n;
    }
  }
}

/** Occurrences de la règle comprises dans [from, to] (bornes incluses), par ordre croissant. */
export function occurrencesBetween(
  rule: RecurrenceRule,
  dtstart: IsoDate,
  from: IsoDate,
  to: IsoDate,
): IsoDate[] {
  const toN = toDayNumber(parseIso(to));
  const out: IsoDate[] = [];
  if (to < from) return out;
  for (const n of iterate(rule, dtstart, from)) {
    if (n > toN) break;
    out.push(fromDayNumber(n));
  }
  return out;
}

/** Première occurrence ≥ `onOrAfter` (et ≥ `dtstart`). Une règle sans fin en a toujours une. */
export function nextOccurrence(
  rule: RecurrenceRule,
  dtstart: IsoDate,
  onOrAfter: IsoDate,
): IsoDate {
  const it = iterate(rule, dtstart, onOrAfter).next();
  return fromDayNumber(it.value as number);
}

// ── Libellé français ────────────────────────────────────────────────────────
const WEEKDAY_NAMES: Record<Weekday, string> = {
  MO: "lundi",
  TU: "mardi",
  WE: "mercredi",
  TH: "jeudi",
  FR: "vendredi",
  SA: "samedi",
  SU: "dimanche",
};
const MONTH_NAMES = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
const dayLabel = (d: number) => (d === 1 ? "1er" : String(d));
const joinFr = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} et ${items.at(-1)}`;

/** « Tous les mois le 5 », « Toutes les 2 semaines le lundi », « Tous les mois le dernier jour »… */
export function describeRule(rule: RecurrenceRule, dtstart: IsoDate): string {
  const r = normalizeRule(rule);
  const start = parseIso(dtstart);
  const n = r.interval;
  if (r.freq === "WEEKLY") {
    const days = r.byDay ?? [RECURRENCE_WEEKDAYS[weekdayIndex(toDayNumber(start))]!];
    if (days.length === 7)
      return n === 1 ? "Tous les jours" : `Tous les jours, une semaine sur ${n}`;
    const prefix = n === 1 ? "Toutes les semaines" : `Toutes les ${n} semaines`;
    return `${prefix} ${joinFr(days.map((d) => `le ${WEEKDAY_NAMES[d]}`))}`;
  }
  if (r.freq === "MONTHLY") {
    const prefix = n === 1 ? "Tous les mois" : `Tous les ${n} mois`;
    const d = r.byMonthDay ?? start.d;
    return `${prefix} ${d === -1 ? "le dernier jour" : `le ${dayLabel(d)}`}`;
  }
  const prefix = n === 1 ? "Tous les ans" : `Tous les ${n} ans`;
  return `${prefix} le ${dayLabel(start.d)} ${MONTH_NAMES[start.m - 1]}`;
}
