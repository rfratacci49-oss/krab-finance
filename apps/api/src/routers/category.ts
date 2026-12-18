import { and, asc, desc, eq, getTableColumns, inArray, isNull, max, schema, sql } from "@krab/db";
import {
  categoryCreateInput,
  categoryRecentInput,
  categoryUpdateInput,
  idInput,
} from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { type Db, assertOwned, notFound } from "../services/common";
import { protectedProcedure, router } from "../trpc";

const { category, transaction, transactionSplit } = schema;

/** Nombre de transactions récentes examinées par `category.recent`. */
export const RECENT_TRANSACTIONS_WINDOW = 100;

/**
 * Hiérarchie limitée à un niveau (catégorie → sous-catégorie) : les agrégats en dépendent.
 * Le parent doit être une catégorie principale, de même nature, et la catégorie ne doit pas avoir d'enfants.
 */
async function assertValidParent(
  db: Db,
  userId: string,
  id: string | null,
  parentId: string | null | undefined,
  kind: string | undefined,
) {
  if (!parentId) return;
  if (parentId === id)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Une catégorie ne peut pas être son propre parent",
    });
  await assertOwned(db, userId, "category", [parentId]);
  const [parent] = await db.select().from(category).where(eq(category.id, parentId));
  if (parent!.parentId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Une sous-catégorie ne peut pas avoir de sous-catégorie",
    });
  }
  if (kind && parent!.kind !== kind) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "La sous-catégorie doit être de même nature que son parent",
    });
  }
  if (id) {
    const children = await db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.parentId, id), isNull(category.deletedAt)));
    if (children.length) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Cette catégorie a des sous-catégories : elle doit rester principale",
      });
    }
  }
}

export const categoryRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.db
      .select()
      .from(category)
      .where(
        and(
          eq(category.userId, ctx.userId),
          isNull(category.deletedAt),
          isNull(category.archivedAt),
        ),
      )
      .orderBy(asc(category.sortOrder)),
  ),
  /**
   * Catégories les plus utilisées parmi les 100 dernières dépenses, revenus et remboursements
   * (par date puis création), à égalité la plus récemment utilisée. Calcul SQL, isolé par utilisateur.
   */
  recent: protectedProcedure.input(categoryRecentInput).query(({ ctx, input }) => {
    const recentTx = ctx.db.$with("recent_tx").as(
      ctx.db
        .select({ id: transaction.id, date: transaction.date, createdAt: transaction.createdAt })
        .from(transaction)
        .where(
          and(
            eq(transaction.userId, ctx.userId),
            isNull(transaction.deletedAt),
            inArray(transaction.type, ["expense", "income", "refund"]),
          ),
        )
        .orderBy(desc(transaction.date), desc(transaction.createdAt))
        .limit(RECENT_TRANSACTIONS_WINDOW),
    );
    const uses = sql<number>`count(*)::int`;
    return ctx.db
      .with(recentTx)
      .select({ ...getTableColumns(category), uses })
      .from(transactionSplit)
      .innerJoin(recentTx, eq(recentTx.id, transactionSplit.transactionId))
      .innerJoin(category, eq(category.id, transactionSplit.categoryId))
      .where(
        and(
          eq(category.userId, ctx.userId),
          eq(category.kind, input.kind),
          isNull(category.deletedAt),
          isNull(category.archivedAt),
        ),
      )
      .groupBy(category.id)
      .orderBy(
        desc(uses),
        desc(max(recentTx.date)),
        desc(max(recentTx.createdAt)),
        asc(category.sortOrder),
      )
      .limit(input.limit);
  }),
  create: protectedProcedure.input(categoryCreateInput).mutation(async ({ ctx, input }) => {
    await assertValidParent(ctx.db, ctx.userId, null, input.parentId, input.kind);
    const [created] = await ctx.db
      .insert(category)
      .values({ ...input, userId: ctx.userId })
      .returning();
    return created!;
  }),
  update: protectedProcedure.input(categoryUpdateInput).mutation(async ({ ctx, input }) => {
    const { id, ...values } = input;
    const [current] = await ctx.db
      .select()
      .from(category)
      .where(and(eq(category.id, id), eq(category.userId, ctx.userId), isNull(category.deletedAt)));
    if (!current) throw notFound("Catégorie");
    await assertValidParent(ctx.db, ctx.userId, id, values.parentId, values.kind ?? current.kind);
    if (values.kind && values.kind !== current.kind) {
      const used = await ctx.db
        .select({ id: transactionSplit.id })
        .from(transactionSplit)
        .where(eq(transactionSplit.categoryId, id))
        .limit(1);
      if (used.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Catégorie déjà utilisée : impossible de passer de dépense à revenu (ou l'inverse)",
        });
      }
    }
    const [updated] = await ctx.db
      .update(category)
      .set(values)
      .where(
        and(
          eq(category.id, id),
          eq(category.userId, ctx.userId),
          eq(category.isSystem, false),
          isNull(category.deletedAt),
        ),
      )
      .returning();
    if (!updated) throw notFound("Catégorie");
    return updated;
  }),
  /** Archiver conserve l'historique : les transactions passées gardent leur catégorie. */
  archive: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const [archived] = await ctx.db
      .update(category)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(category.id, input.id),
          eq(category.userId, ctx.userId),
          eq(category.isSystem, false),
        ),
      )
      .returning();
    if (!archived) throw notFound("Catégorie");
    return archived;
  }),
});
