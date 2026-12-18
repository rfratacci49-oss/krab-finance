/**
 * Dates calendaires « AAAA-MM-JJ » (sans fuseau), comme l'API.
 * Formatage français fait à la main : résultat identique sur Hermes, iOS, Android et le Web.
 */
const MONTHS = [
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
const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

const pad = (n: number) => String(n).padStart(2, "0");

/** Date locale de l'appareil au format ISO. */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function currentMonth(now = new Date()): string {
  return todayIso(now).slice(0, 7);
}

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map((x) => Number.parseInt(x, 10));
  return { y: y ?? 1970, m: m ?? 1, d: d ?? 1 };
}

export function addDays(iso: string, delta: number): string {
  const { y, m, d } = parts(iso);
  const date = new Date(Date.UTC(y, m - 1, d + delta));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Vérifie le format et l'existence de la date (pas de 31 février). */
export function isValidIsoDate(iso: string): boolean {
  if (!ISO_DATE.test(iso)) return false;
  return addDays(iso, 0) === iso;
}

/** « 16 décembre 2026 » */
export function formatDate(iso: string): string {
  const { y, m, d } = parts(iso);
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** En-tête de groupe : « Aujourd'hui », « Hier », sinon « Mercredi 16 décembre ». */
export function formatDayHeader(iso: string, today = todayIso()): string {
  if (iso === today) return "Aujourd'hui";
  if (iso === addDays(today, -1)) return "Hier";
  const { y, m, d } = parts(iso);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return capitalize(`${weekday} ${d === 1 ? "1er" : d} ${MONTHS[m - 1]}${sameYear ? "" : ` ${y}`}`);
}

/** Libellé court pour un choix de date : « Aujourd'hui », « Hier », sinon la date. */
export function formatShortDate(iso: string, today = todayIso()): string {
  if (iso === today) return "Aujourd'hui";
  if (iso === addDays(today, -1)) return "Hier";
  return formatDate(iso);
}

/** « décembre 2026 » (« Décembre 2026 » en début de phrase avec `capitalized`). */
export function formatMonth(month: string, capitalized = false): string {
  const { y, m } = parts(`${month}-01`);
  const label = `${MONTHS[m - 1]} ${y}`;
  return capitalized ? capitalize(label) : label;
}
