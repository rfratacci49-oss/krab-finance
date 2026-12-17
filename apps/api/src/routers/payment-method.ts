import { and, asc, eq, isNull, schema } from "@krab/db";
import { idInput, paymentMethodCreateInput } from "@krab/validation";
import { assertOwned, notFound } from "../services/common";
import { protectedProcedure, router } from "../trpc";

const { paymentMethod } = schema;

export const paymentMethodRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.db
      .select()
      .from(paymentMethod)
      .where(
        and(
          eq(paymentMethod.userId, ctx.userId),
          isNull(paymentMethod.deletedAt),
          isNull(paymentMethod.archivedAt),
        ),
      )
      .orderBy(asc(paymentMethod.createdAt)),
  ),
  create: protectedProcedure.input(paymentMethodCreateInput).mutation(async ({ ctx, input }) => {
    await assertOwned(ctx.db, ctx.userId, "account", [input.accountId]);
    const [created] = await ctx.db
      .insert(paymentMethod)
      .values({ ...input, userId: ctx.userId })
      .returning();
    return created!;
  }),
  archive: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const [archived] = await ctx.db
      .update(paymentMethod)
      .set({ archivedAt: new Date() })
      .where(and(eq(paymentMethod.id, input.id), eq(paymentMethod.userId, ctx.userId)))
      .returning();
    if (!archived) throw notFound("Moyen de paiement");
    return archived;
  }),
});
