import { type Cents, formatMoney, monthRange, toDecimalString } from "@krab/domain";

export const money = (cents: bigint) => formatMoney(cents);
export const signedMoney = (cents: bigint) => formatMoney(cents, { signDisplay: "exceptZero" });

/** Valeur de champ de saisie (« 12,50 ») à partir de centimes, sans flottant. */
export const moneyInputValue = (cents: Cents) => toDecimalString(cents).replace(".", ",");

const pad = (n: number) => String(n).padStart(2, "0");

/** Date du jour en heure locale (toISOString donnerait la date UTC, donc parfois la veille). */
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Mois courant (AAAA-MM) en heure locale. */
export const currentMonth = () => todayIso().slice(0, 7);

/** Construit une date locale (midi, pour éviter tout effet de fuseau) à partir d'AAAA-MM-JJ. */
const localDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d ?? 1, 12);
};

const dayFormatter = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const shortFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const monthFormatter = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const monthShortFormatter = new Intl.DateTimeFormat("fr-FR", { month: "short" });

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** « Mercredi 17 décembre 2026 » */
export const formatDay = (iso: string) => capitalize(dayFormatter.format(localDate(iso)));
/** « 17 déc. 2026 » */
export const formatDate = (iso: string) => shortFormatter.format(localDate(iso));
/** « Décembre 2026 » */
export const formatMonth = (month: string) => capitalize(monthFormatter.format(localDate(month)));
/** « déc. » */
export const formatMonthShort = (month: string) => monthShortFormatter.format(localDate(month));

/** Bornes incluses d'un mois pour le filtre `transaction.list` ({ from, to }). */
export function monthBounds(month: string) {
  const { start, endExclusive } = monthRange(month);
  const last = localDate(endExclusive);
  last.setDate(last.getDate() - 1);
  return {
    from: start,
    to: `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`,
  };
}

/** Points de base (10 000 = 100 %) → pourcentage lisible (« 82 % »). Affichage uniquement. */
export const formatBp = (bp: bigint) => `${(bp / 100n).toString()} %`;
/** Points de base → largeur de barre (0–100). Conversion d'affichage uniquement. */
export const bpToPercent = (bp: bigint) => Number(bp) / 100;
