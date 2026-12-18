import { type Database, type SQLWrapper, and, eq, inArray, isNull, schema, sql } from "@krab/db";
import { TRPCError } from "@trpc/server";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Db = Database | Tx;

/** SUM(...) en bigint exact (centimes). PostgreSQL renvoie un int8 sous forme de chaîne. */
export const sumCents = (expr: SQLWrapper) =>
  sql<bigint>`coalesce(sum(${expr}), 0)::bigint`.mapWith((v: string | number | bigint) =>
    BigInt(v),
  );

export const notFound = (what: string) =>
  new TRPCError({ code: "NOT_FOUND", message: `${what} introuvable` });

/** Vérifie que tous les identifiants fournis appartiennent à l'utilisateur (sinon 404, sans révéler leur existence). */
export async function assertOwned(
  db: Db,
  userId: string,
  table: "account" | "category" | "project" | "paymentMethod",
  ids: (string | null | undefined)[],
  { allowArchived = false }: { allowArchived?: boolean } = {},
) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return;
  const t = schema[table];
  const conds = [inArray(t.id, unique), eq(t.userId, userId), isNull(t.deletedAt)];
  if (!allowArchived && "archivedAt" in t) conds.push(isNull(t.archivedAt));
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(and(...conds));
  if (rows.length !== unique.length) {
    const labels = {
      account: "Compte",
      category: "Catégorie",
      project: "Projet",
      paymentMethod: "Moyen de paiement",
    };
    throw notFound(labels[table]);
  }
}

/** Les dépenses prévues doivent appartenir au projet indiqué (lui-même vérifié). */
export async function assertProjectCategories(
  db: Db,
  userId: string,
  pairs: { projectId?: string | null; projectCategoryId?: string | null }[],
) {
  for (const p of pairs) {
    if (!p.projectCategoryId) continue;
    if (!p.projectId)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Dépense prévue sans projet" });
    const [row] = await db
      .select({ id: schema.projectCategory.id })
      .from(schema.projectCategory)
      .innerJoin(schema.project, eq(schema.project.id, schema.projectCategory.projectId))
      .where(
        and(
          eq(schema.projectCategory.id, p.projectCategoryId),
          eq(schema.projectCategory.projectId, p.projectId),
          isNull(schema.projectCategory.deletedAt),
          eq(schema.project.userId, userId),
        ),
      );
    if (!row) throw notFound("Dépense prévue");
  }
}

/**
 * Recalcule le solde matérialisé d'un compte à partir de ses écritures.
 * Solde = solde initial + Σ montants (hors supprimées, hors planifiées).
 */
export async function recomputeBalance(db: Db, accountId: string) {
  const { account, transaction } = schema;
  await db
    .update(account)
    .set({
      currentBalance: sql`${account.initialBalance} + coalesce((
        select sum(${transaction.amount}) from ${transaction}
        where ${transaction.accountId} = ${accountId}
          and ${transaction.deletedAt} is null
          and ${transaction.status} <> 'planned'
      ), 0)`,
    })
    .where(eq(account.id, accountId));
}

export async function audit(
  db: Db,
  userId: string,
  entity: string,
  entityId: string,
  action: string,
  diff?: unknown,
) {
  await db.insert(schema.auditLog).values({
    userId,
    entity,
    entityId,
    action,
    diff:
      diff === undefined
        ? null
        : JSON.parse(JSON.stringify(diff, (_k, v) => (typeof v === "bigint" ? v.toString() : v))),
  });
}

/**
 * Verrouille les comptes (SELECT … FOR UPDATE, dans l'ordre des identifiants pour éviter les interblocages).
 * À appeler au début de toute écriture : deux opérations concurrentes sur un même compte sont sérialisées,
 * et le recalcul du solde voit toujours les écritures déjà validées.
 */
export async function lockAccounts(db: Db, accountIds: string[]) {
  const ids = [...new Set(accountIds)].sort();
  if (ids.length === 0) return;
  await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(inArray(schema.account.id, ids))
    .orderBy(schema.account.id)
    .for("update");
}
