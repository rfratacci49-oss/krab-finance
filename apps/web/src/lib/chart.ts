import { formatMoney } from "@krab/domain";

/**
 * Conversion centimes → euros en nombre flottant, UNIQUEMENT pour le tracé des graphiques Recharts
 * (positions et hauteurs). Les libellés et infobulles relisent toujours la valeur en centimes
 * d'origine et passent par `formatMoney`.
 */
export const toChartNumber = (cents: bigint) => Number(cents) / 100;

/**
 * Graduation d'axe : valeur ronde calculée par Recharts (en euros) → libellé formaté.
 * Arrondi à l'euro, affichage seulement (aucun calcul financier).
 */
export const axisMoney = (value: number) =>
  formatMoney(BigInt(Math.round(value)) * 100n).replace(/,00(?=\u00a0€)/, "");

export const CHART_COLORS = {
  income: "var(--kf-income)",
  expense: "var(--kf-expense)",
  transfer: "var(--kf-transfer)",
  primary: "var(--kf-primary)",
  warning: "var(--kf-warning)",
  muted: "var(--kf-text-muted)",
  border: "var(--kf-border)",
  grid: "var(--kf-border)",
} as const;
