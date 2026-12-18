import type { Occurrence } from "./types";
import { formatDate } from "./dates";

type Sortable = Pick<Occurrence, "status" | "overdue" | "date" | "label">;

/** Rang d'affichage : en retard, puis à venir, puis validées. */
function rank(o: Sortable): number {
  if (o.status !== "planned") return 2;
  return o.overdue ? 0 : 1;
}

/**
 * Échéances du mois dans l'ordre d'action : en retard d'abord, puis à venir, puis validées
 * (chaque groupe par date, puis libellé). Ne modifie pas la liste reçue.
 */
export function sortOccurrences<T extends Sortable>(items: readonly T[]): T[] {
  return [...items].sort(
    (a, b) =>
      rank(a) - rank(b) || a.date.localeCompare(b.date) || a.label.localeCompare(b.label, "fr"),
  );
}

export type OccurrenceState = "overdue" | "planned" | "confirmed";

export function occurrenceState(o: Pick<Occurrence, "status" | "overdue">): OccurrenceState {
  if (o.status !== "planned") return "confirmed";
  return o.overdue ? "overdue" : "planned";
}

/** « En retard · prévue le 2 décembre 2026 », « Prévue le 5 décembre 2026 », « Validée · … ». */
export function occurrenceStatusText(o: Pick<Occurrence, "status" | "overdue" | "date">): string {
  const state = occurrenceState(o);
  if (state === "overdue") return `En retard · prévue le ${formatDate(o.date)}`;
  if (state === "planned") return `Prévue le ${formatDate(o.date)}`;
  return `Validée · ${formatDate(o.date)}`;
}
