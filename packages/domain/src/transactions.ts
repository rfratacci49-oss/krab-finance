import { type Cents, sum } from "./money";

/**
 * Types de transaction (ADR 0005).
 * - expense / income : comptent dans les statistiques
 * - refund : réduit la dépense nette de sa catégorie (n'est pas un revenu)
 * - transfer : mouvement entre deux comptes de l'utilisateur, neutre
 * - adjustment : correction manuelle de solde, neutre
 */
export const TRANSACTION_TYPES = ["expense", "income", "refund", "transfer", "adjustment"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export interface SplitInput {
  amount: Cents;
  categoryId?: string | null;
  projectId?: string | null;
}

export class SplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SplitError";
  }
}

/** Signe attendu du montant d'une transaction selon son type (saisie toujours positive). */
export function signedAmount(type: "expense" | "income" | "refund", positiveAmount: Cents): Cents {
  if (positiveAmount <= 0n) throw new SplitError("Le montant doit être strictement positif");
  // Transferts et ajustements : le sens dépend du compte, il est fixé par le service, pas ici.
  return type === "expense" ? -positiveAmount : positiveAmount;
}

/**
 * Invariant central : Σ ventilations = montant, toutes du même signe, aucune nulle.
 * Une transaction simple a une ventilation unique égale au montant.
 */
export function assertValidSplits(total: Cents, splits: readonly SplitInput[]): void {
  if (splits.length === 0) throw new SplitError("Au moins une ventilation est requise");
  for (const s of splits) {
    if (s.amount === 0n) throw new SplitError("Une ventilation ne peut pas être nulle");
    if (s.amount < 0n !== total < 0n) {
      throw new SplitError("Les ventilations doivent avoir le même signe que la transaction");
    }
  }
  const total_ = sum(splits.map((s) => s.amount));
  if (total_ !== total) {
    throw new SplitError(`La somme des ventilations (${total_}) diffère du montant (${total})`);
  }
}

export interface StatTransaction {
  type: TransactionType;
  splits: readonly SplitInput[];
}

export interface PeriodTotals {
  income: Cents; // positif
  expense: Cents; // positif, net des remboursements
  savingsCapacity: Cents; // income - expense
}

/**
 * Totaux d'une période. Chaque ventilation est comptée une seule fois,
 * même si elle appartient aussi à un projet. Transferts et ajustements exclus.
 */
export function periodTotals(transactions: readonly StatTransaction[]): PeriodTotals {
  let income = 0n;
  let expense = 0n;
  for (const t of transactions) {
    const amount = sum(t.splits.map((s) => s.amount));
    switch (t.type) {
      case "income":
        income += amount;
        break;
      case "expense":
        expense += -amount;
        break;
      case "refund":
        expense -= amount;
        break;
      case "transfer":
      case "adjustment":
        break;
    }
  }
  return { income, expense, savingsCapacity: income - expense };
}

/** Dépense nette par catégorie (remboursements déduits). */
export function expenseByCategory(transactions: readonly StatTransaction[]): Map<string, Cents> {
  const result = new Map<string, Cents>();
  for (const t of transactions) {
    if (t.type !== "expense" && t.type !== "refund") continue;
    for (const s of t.splits) {
      if (!s.categoryId) continue;
      result.set(s.categoryId, (result.get(s.categoryId) ?? 0n) - s.amount);
    }
  }
  return result;
}
