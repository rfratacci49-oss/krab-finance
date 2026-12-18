/**
 * Périodes budgétaires. Décision (17/12/2026) : le mois budgétaire commence le 1er.
 * Les dates sont des chaînes ISO « AAAA-MM-JJ » (dates calendaires, sans fuseau).
 */

export type IsoDate = string; // "2026-01-31"
export type MonthKey = string; // "2026-01"

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;

export function monthKeyOf(date: IsoDate): MonthKey {
  const m = ISO_DATE.exec(date);
  if (!m) throw new RangeError(`Date invalide : ${date}`);
  return `${m[1]}-${m[2]}`;
}

function parseMonth(month: MonthKey): { year: number; month: number } {
  const m = MONTH_KEY.exec(month);
  if (!m) throw new RangeError(`Mois invalide : ${month}`);
  const monthNumber = Number(m[2]);
  if (monthNumber < 1 || monthNumber > 12) throw new RangeError(`Mois invalide : ${month}`);
  return { year: Number(m[1]), month: monthNumber };
}

function fmt(year: number, month: number): MonthKey {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function addMonths(month: MonthKey, delta: number): MonthKey {
  const { year, month: mm } = parseMonth(month);
  const index = year * 12 + (mm - 1) + delta;
  return fmt(Math.floor(index / 12), (index % 12) + 1);
}

/** Nombre de mois de `from` à `to` (« 2026-12 » → « 2027-06 » = 6 ; négatif si `to` précède). */
export function monthsBetween(from: MonthKey, to: MonthKey): number {
  const a = parseMonth(from);
  const b = parseMonth(to);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export const previousMonth = (month: MonthKey): MonthKey => addMonths(month, -1);
export const nextMonth = (month: MonthKey): MonthKey => addMonths(month, 1);

/** Intervalle [start, endExclusive) du mois budgétaire. */
export function monthRange(month: MonthKey): { start: IsoDate; endExclusive: IsoDate } {
  parseMonth(month);
  return { start: `${month}-01`, endExclusive: `${nextMonth(month)}-01` };
}

export function isInMonth(date: IsoDate, month: MonthKey): boolean {
  const { start, endExclusive } = monthRange(month);
  return date >= start && date < endExclusive;
}
