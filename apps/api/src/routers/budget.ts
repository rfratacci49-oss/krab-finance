import { budgetLineInput, idInput, monthInput, moneyInput } from "@krab/validation";
import {
  copyFromPrevious,
  deleteLine,
  ensurePeriod,
  getBudget,
  setExpectedIncome,
  upsertLine,
} from "../services/budget";
import { syncRecurring, todayFor } from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

export const budgetRouter = router({
  get: protectedProcedure.input(monthInput).query(async ({ ctx, input }) => {
    // Validation automatique des échéances récurrentes arrivées (autoPost) avant le calcul.
    await syncRecurring(ctx.db, ctx.userId, todayFor(ctx));
    return getBudget(ctx.db, ctx.userId, input.month);
  }),
  create: protectedProcedure
    .input(monthInput)
    .mutation(({ ctx, input }) => ensurePeriod(ctx.db, ctx.userId, input.month)),
  copyFromPrevious: protectedProcedure
    .input(monthInput)
    .mutation(({ ctx, input }) => copyFromPrevious(ctx.db, ctx.userId, input.month)),
  upsertLine: protectedProcedure
    .input(budgetLineInput)
    .mutation(({ ctx, input }) => upsertLine(ctx.db, ctx.userId, input)),
  deleteLine: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deleteLine(ctx.db, ctx.userId, input.id)),
  setExpectedIncome: protectedProcedure
    .input(monthInput.extend({ amount: moneyInput.nullable() }))
    .mutation(({ ctx, input }) => setExpectedIncome(ctx.db, ctx.userId, input.month, input.amount)),
});
