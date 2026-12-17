import { type Cents, percentBasisPoints } from "./money";

export type BudgetStatus = "ok" | "warning" | "over";

/** Seuil d'alerte : 80 % consommé. */
export const WARNING_THRESHOLD_BP = 8_000n;

export interface BudgetLineFigures {
  planned: Cents;
  consumed: Cents; // dépense nette, positive
  carryOver?: Cents; // report du mois précédent (positif ou négatif)
}

export interface BudgetLineState {
  available: Cents;
  remaining: Cents;
  consumedBp: bigint; // points de base
  status: BudgetStatus;
}

/** Le consommé n'est jamais stocké : il est calculé à partir des ventilations (ADR 0005). */
export function budgetLineState({
  planned,
  consumed,
  carryOver = 0n,
}: BudgetLineFigures): BudgetLineState {
  const available = planned + carryOver;
  const remaining = available - consumed;
  const consumedBp = percentBasisPoints(consumed, available);
  const status: BudgetStatus =
    remaining < 0n
      ? "over"
      : consumedBp >= WARNING_THRESHOLD_BP && consumed > 0n
        ? "warning"
        : "ok";
  return { available, remaining, consumedBp, status };
}

export interface MonthlyPlanFigures {
  expectedIncome: Cents;
  fixedCharges: Cents; // Σ prévu des lignes « charges fixes »
  allocated: Cents; // Σ prévu de toutes les lignes hors revenus
}

/** Indicateurs repris du fichier Excel de Le Krab. */
export function monthlyPlan({ expectedIncome, fixedCharges, allocated }: MonthlyPlanFigures) {
  return {
    /** Revenus − charges fixes */
    resteAVivre: expectedIncome - fixedCharges,
    /** Revenus − tout ce qui est budgété (objectif : 0) */
    resteAAffecter: expectedIncome - allocated,
  };
}
