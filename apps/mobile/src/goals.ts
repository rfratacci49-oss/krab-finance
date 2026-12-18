import { formatMoney } from "@krab/domain";
import { formatMonth } from "./dates";
import type { Goal } from "./types";

/**
 * Objectifs d'épargne (consultation mobile) : textes affichés et lus par les lecteurs d'écran.
 * Tous les chiffres viennent de l'API (`goal.list`), aucun calcul financier ici.
 */
export type GoalStatus = Goal["status"];

const STATUS_LABELS: Record<GoalStatus, string> = {
  reached: "Atteint",
  ahead: "En avance",
  behind: "En retard",
  no_deadline: "Sans échéance",
  archived: "Archivé",
};

export function goalStatusText(status: GoalStatus): string {
  return STATUS_LABELS[status];
}

/** Ton du statut, traduit en couleur par l'écran. */
export type GoalTone = "success" | "primary" | "warning" | "neutral";

export function goalStatusTone(status: GoalStatus): GoalTone {
  if (status === "reached") return "success";
  if (status === "ahead") return "primary";
  if (status === "behind") return "warning";
  return "neutral";
}

/** Seuls les objectifs actifs sont suivis sur mobile (terminés et archivés : sur le Web). */
export function activeGoals<T extends Pick<Goal, "state">>(goals: readonly T[]): T[] {
  return goals.filter((g) => g.state === "active");
}

/** Pourcentage entier, arrondi par défaut (99,99 % reste 99 %) ; peut dépasser 100. */
export function goalPercent(progressBp: bigint): bigint {
  return progressBp <= 0n ? 0n : progressBp / 100n;
}

/** « 1 200,00 € sur 4 000,00 € » */
export function goalProgressText(g: Pick<Goal, "saved" | "targetAmount">): string {
  return `${formatMoney(g.saved)} sur ${formatMoney(g.targetAmount)}`;
}

type EffortFields = Pick<Goal, "monthlyEffort" | "targetDate">;

/**
 * « 85,00 € par mois jusqu'en juin 2027 » ; null sans échéance ou si l'objectif est déjà atteint.
 */
export function goalEffortText(g: EffortFields): string | null {
  if (g.monthlyEffort === null || g.monthlyEffort <= 0n || !g.targetDate) return null;
  return `${formatMoney(g.monthlyEffort)} par mois jusqu'en ${formatMonth(g.targetDate.slice(0, 7))}`;
}

/** « Atteinte estimée en juin 2027, au rythme de ton épargne récente » ; null sans estimation (montant saisi, épargne nulle…). */
export function goalEstimateText(estimatedMonth: string | null): string | null {
  if (!estimatedMonth || !/^\d{4}-(0[1-9]|1[0-2])$/.test(estimatedMonth)) return null;
  return `Atteinte estimée en ${formatMonth(estimatedMonth)}, au rythme de ton épargne récente`;
}

type LabelFields = Pick<
  Goal,
  | "name"
  | "saved"
  | "targetAmount"
  | "progressBp"
  | "status"
  | "monthlyEffort"
  | "targetDate"
  | "estimatedMonth"
  | "accountName"
  | "accountUnavailable"
>;

/** Libellé accessible complet d'une ligne d'objectif. */
export function goalAccessibilityLabel(g: LabelFields): string {
  return [
    `Objectif ${g.name} : ${goalProgressText(g)}`,
    goalStatusText(g.status),
    goalEffortText(g),
    g.status === "reached" ? null : goalEstimateText(g.estimatedMonth)?.toLowerCase(),
    g.accountUnavailable
      ? "compte lié indisponible"
      : g.accountName
        ? `compte lié : ${g.accountName}`
        : "montant saisi à la main",
  ]
    .filter(Boolean)
    .join(", ");
}
