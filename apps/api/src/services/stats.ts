/** Statistiques du tableau de bord. Transferts et ajustements exclus des revenus / dépenses. */
import { and, eq, gte, inArray, isNull, lt, ne, schema, sql } from "@krab/db";
import { addMonths, monthRange } from "@krab/domain";
import { SAVINGS_ACCOUNT_TYPES, monthTotals, netSavings, sumsByCategory } from "./aggregates";
import { type Db, sumCents } from "./common";

const { category, account, transaction, transactionSplit } = schema;

export async function monthOverview(db: Db, userId: string, month: string) {
  const totals = await monthTotals(db, userId, month);
  const savings = await netSavings(db, userId, month);
  const sums = await sumsByCategory(db, userId, month);
  const cats = await db.select().from(category).where(eq(category.userId, userId));
  const byId = new Map(cats.map((c) => [c.id, c]));
  // Regroupement par catégorie principale (les sous-catégories remontent à leur parent).
  const grouped = new Map<string, bigint>();
  for (const s of sums) {
    if (s.total >= 0n && !(s.categoryId && byId.get(s.categoryId)?.kind === "expense")) continue;
    const key = s.parentId ?? s.categoryId ?? "uncategorized";
    grouped.set(key, (grouped.get(key) ?? 0n) - s.total);
  }
  const byCategory = [...grouped.entries()]
    .filter(([, v]) => v > 0n)
    .map(([id, amount]) => {
      const c = byId.get(id);
      return {
        categoryId: id === "uncategorized" ? null : id,
        name: c?.name ?? "Sans catégorie",
        color: c?.color ?? "#94a3b8",
        amount,
      };
    })
    .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0));
  return { month, ...totals, savings, byCategory };
}

/**
 * Évolution mensuelle : revenus, dépenses, épargne nette et patrimoine en fin de mois.
 * 4 requêtes groupées quel que soit le nombre de mois.
 */
export async function evolution(db: Db, userId: string, endMonth: string, months: number) {
  const list = Array.from({ length: months }, (_, i) => addMonths(endMonth, i - months + 1));
  const start = monthRange(list[0]!).start;
  const end = monthRange(endMonth).endExclusive;
  const monthOf = sql<string>`to_char(${transaction.date}, 'YYYY-MM')`;
  const real = and(
    eq(transaction.userId, userId),
    isNull(transaction.deletedAt),
    ne(transaction.status, "planned"),
  );

  const flows = await db
    .select({ month: monthOf, type: transaction.type, total: sumCents(transactionSplit.amount) })
    .from(transactionSplit)
    .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
    .where(
      and(
        real,
        gte(transaction.date, start),
        lt(transaction.date, end),
        inArray(transaction.type, ["expense", "income", "refund"]),
      ),
    )
    .groupBy(monthOf, transaction.type);

  const savings = await db
    .select({ month: monthOf, total: sumCents(transaction.amount) })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(
      and(
        real,
        gte(transaction.date, start),
        lt(transaction.date, end),
        eq(transaction.type, "transfer"),
        inArray(account.type, [...SAVINGS_ACCOUNT_TYPES]),
      ),
    )
    .groupBy(monthOf);

  // Patrimoine : soldes initiaux + écritures antérieures à la période, puis cumul mois par mois.
  const netWorthAccounts = and(
    eq(account.userId, userId),
    isNull(account.deletedAt),
    eq(account.includeInNetWorth, true),
  );
  const [initial] = await db
    .select({ total: sumCents(account.initialBalance) })
    .from(account)
    .where(netWorthAccounts);
  const [before] = await db
    .select({ total: sumCents(transaction.amount) })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(and(real, netWorthAccounts, lt(transaction.date, start)));
  const movements = await db
    .select({ month: monthOf, total: sumCents(transaction.amount) })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(and(real, netWorthAccounts, gte(transaction.date, start), lt(transaction.date, end)))
    .groupBy(monthOf);

  let netWorth = (initial?.total ?? 0n) + (before?.total ?? 0n);
  return list.map((m) => {
    const get = (t: string) => flows.find((f) => f.month === m && f.type === t)?.total ?? 0n;
    const income = get("income");
    const expense = -get("expense") - get("refund");
    netWorth += movements.find((x) => x.month === m)?.total ?? 0n;
    return {
      month: m,
      income,
      expense,
      savingsCapacity: income - expense,
      savings: savings.find((x) => x.month === m)?.total ?? 0n,
      netWorth,
    };
  });
}
