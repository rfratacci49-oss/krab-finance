/** Statistiques du tableau de bord. Transferts et ajustements exclus des revenus / dépenses. */
import { and, eq, inArray, isNull, lt, ne, schema } from "@krab/db";
import { addMonths, monthRange } from "@krab/domain";
import { monthTotals, netSavings, sumsByCategory } from "./aggregates";
import { type Db, sumCents } from "./common";

const { category, account, transaction } = schema;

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

/** Évolution mensuelle : revenus, dépenses, épargne nette et patrimoine en fin de mois. */
export async function evolution(db: Db, userId: string, endMonth: string, months: number) {
  const list = Array.from({ length: months }, (_, i) => addMonths(endMonth, i - months + 1));
  const accounts = await db
    .select({ id: account.id, initial: account.initialBalance })
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        isNull(account.deletedAt),
        eq(account.includeInNetWorth, true),
      ),
    );
  const initialTotal = accounts.reduce((a, x) => a + x.initial, 0n);
  const ids = accounts.map((a) => a.id);
  const result = [];
  for (const m of list) {
    const totals = await monthTotals(db, userId, m);
    const savings = await netSavings(db, userId, m);
    let netWorth = initialTotal;
    if (ids.length) {
      const [row] = await db
        .select({ total: sumCents(transaction.amount) })
        .from(transaction)
        .where(
          and(
            inArray(transaction.accountId, ids),
            isNull(transaction.deletedAt),
            ne(transaction.status, "planned"),
            lt(transaction.date, monthRange(m).endExclusive),
          ),
        );
      netWorth += row?.total ?? 0n;
    }
    result.push({ month: m, ...totals, savings, netWorth });
  }
  return result;
}
