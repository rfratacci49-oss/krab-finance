import { and, asc, eq, isNull, schema } from "@krab/db";
import { categoryCreateInput, categoryUpdateInput, idInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { assertOwned, notFound } from "../services/common";
import { protectedProcedure, router } from "../trpc";

const { category } = schema;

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
  create: protectedProcedure.input(categoryCreateInput).mutation(async ({ ctx, input }) => {
    await assertOwned(ctx.db, ctx.userId, "category", [input.parentId]);
    const [created] = await ctx.db
      .insert(category)
      .values({ ...input, userId: ctx.userId })
      .returning();
    return created!;
  }),
  update: protectedProcedure.input(categoryUpdateInput).mutation(async ({ ctx, input }) => {
    const { id, ...values } = input;
    if (values.parentId === id)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Une catégorie ne peut pas être son propre parent",
      });
    await assertOwned(ctx.db, ctx.userId, "category", [values.parentId]);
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
