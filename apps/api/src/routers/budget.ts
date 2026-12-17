import { budgetLineInput, idInput, monthInput, moneyInput } from "@krab/validation";
import {
  copyFromPrevious,
  deleteLine,
  ensurePeriod,
  getBudget,
  setExpectedIncome,
  upsertLine,
} from "../services/budget";
import { protectedProcedure, router } from "../trpc";

export const budgetRouter = router({
  get: protectedProcedure
    .input(monthInput)
    .query(({ ctx, input }) => getBudget(ctx.db, ctx.userId, input.month)),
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
