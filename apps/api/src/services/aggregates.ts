/** Agrégations SQL partagées par budgets, projets et statistiques. */
import { and, eq, gte, inArray, isNull, lt, ne, or, schema } from "@krab/db";
import { monthRange } from "@krab/domain";
import { type Db, sumCents } from "./common";

const { transaction, transactionSplit, project, account, category } = schema;

export const SAVINGS_ACCOUNT_TYPES = ["savings_regulated", "savings", "investment"] as const;

/** Conditions communes : écritures réelles (non supprimées, non planifiées) de l'utilisateur sur une période. */
const real = (userId: string, start: string, endExclusive: string) =>
  and(
    eq(transaction.userId, userId),
    isNull(transaction.deletedAt),
    ne(transaction.status, "planned"),
    gte(transaction.date, start),
    lt(transaction.date, endExclusive),
  );

/**
 * Somme signée des ventilations par catégorie sur un mois (dépenses négatives, revenus positifs).
 * `forMonthlyBudget` exclut les dépenses des projets marqués « hors budget mensuel » (règle R19) et
 * celles payées depuis une enveloppe : l'argent a déjà été mis de côté par un versement du budget,
 * la dépense ne fait donc pas baisser le budget du mois une seconde fois.
 */
export async function sumsByCategory(
  db: Db,
  userId: string,
  month: string,
  { forMonthlyBudget = false } = {},
) {
  const { start, endExclusive } = monthRange(month);
  const conds = [
    real(userId, start, endExclusive),
    inArray(transaction.type, ["expense", "income", "refund"]),
  ];
  if (forMonthlyBudget)
    conds.push(
      or(
        isNull(project.id),
        and(eq(project.kind, "project"), eq(project.countsInMonthlyBudget, true)),
      )!,
    );
  const rows = await db
    .select({
      categoryId: transactionSplit.categoryId,
      parentId: category.parentId,
      total: sumCents(transactionSplit.amount),
    })
    .from(transactionSplit)
    .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
    .leftJoin(category, eq(category.id, transactionSplit.categoryId))
    .leftJoin(project, eq(project.id, transactionSplit.projectId))
    .where(and(...conds))
    .groupBy(transactionSplit.categoryId, category.parentId);
  return rows;
}

/** Épargne nette du mois : Σ des transferts arrivant (ou repartant) sur les comptes d'épargne. */
export async function netSavings(db: Db, userId: string, month: string) {
  const { start, endExclusive } = monthRange(month);
  const [row] = await db
    .select({ total: sumCents(transaction.amount) })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(
      and(
        real(userId, start, endExclusive),
        eq(transaction.type, "transfer"),
        inArray(account.type, [...SAVINGS_ACCOUNT_TYPES]),
      ),
    );
  return row?.total ?? 0n;
}

/** Épargne nette du mois par compte d'épargne (transferts uniquement). */
export async function savingsByAccount(db: Db, userId: string, month: string) {
  const { start, endExclusive } = monthRange(month);
  const rows = await db
    .select({ accountId: transaction.accountId, total: sumCents(transaction.amount) })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(
      and(
        real(userId, start, endExclusive),
        eq(transaction.type, "transfer"),
        inArray(account.type, [...SAVINGS_ACCOUNT_TYPES]),
      ),
    )
    .groupBy(transaction.accountId);
  return new Map(rows.map((r) => [r.accountId, r.total]));
}

/** Revenus et dépenses nettes d'un mois (transferts et ajustements exclus, ventilations comptées une fois). */
export async function monthTotals(db: Db, userId: string, month: string) {
  const { start, endExclusive } = monthRange(month);
  const rows = await db
    .select({ type: transaction.type, total: sumCents(transactionSplit.amount) })
    .from(transactionSplit)
    .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
    .where(
      and(
        real(userId, start, endExclusive),
        inArray(transaction.type, ["expense", "income", "refund"]),
      ),
    )
    .groupBy(transaction.type);
  const get = (t: string) => rows.find((r) => r.type === t)?.total ?? 0n;
  const income = get("income");
  const expense = -get("expense") - get("refund");
  return { income, expense, savingsCapacity: income - expense };
}
