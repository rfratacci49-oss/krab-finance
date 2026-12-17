import { and, asc, eq, isNull, schema } from "@krab/db";
import { sum } from "@krab/domain";
import { accountCreateInput, accountUpdateInput, idInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../trpc";

const { account } = schema;

export const accountRouter = router({
  list: protectedProcedure
    .input(
      z.object({ includeArchived: z.boolean().default(false) }).default({ includeArchived: false }),
    )
    .query(({ ctx, input }) =>
      ctx.db
        .select()
        .from(account)
        .where(
          and(
            eq(account.userId, ctx.userId),
            isNull(account.deletedAt),
            input.includeArchived ? undefined : isNull(account.archivedAt),
          ),
        )
        .orderBy(asc(account.sortOrder), asc(account.createdAt)),
    ),

  netWorth: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({ balance: account.currentBalance })
      .from(account)
      .where(
        and(
          eq(account.userId, ctx.userId),
          eq(account.includeInNetWorth, true),
          isNull(account.archivedAt),
          isNull(account.deletedAt),
        ),
      );
    return { total: sum(rows.map((r) => r.balance)) };
  }),

  create: protectedProcedure.input(accountCreateInput).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx.update(account).set({ isDefault: false }).where(eq(account.userId, ctx.userId));
      }
      const [created] = await tx
        .insert(account)
        .values({ ...input, userId: ctx.userId, currentBalance: input.initialBalance })
        .returning();
      return created!;
    });
  }),

  update: protectedProcedure.input(accountUpdateInput).mutation(async ({ ctx, input }) => {
    const { id, ...values } = input;
    return ctx.db.transaction(async (tx) => {
      if (values.isDefault) {
        await tx.update(account).set({ isDefault: false }).where(eq(account.userId, ctx.userId));
      }
      const [updated] = await tx
        .update(account)
        .set(values)
        .where(and(eq(account.id, id), eq(account.userId, ctx.userId)))
        .returning();
      if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable" });
      return updated;
    });
  }),

  archive: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const [archived] = await ctx.db
      .update(account)
      .set({ archivedAt: new Date(), isDefault: false })
      .where(and(eq(account.id, input.id), eq(account.userId, ctx.userId)))
      .returning();
    if (!archived) throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable" });
    return archived;
  }),
});
