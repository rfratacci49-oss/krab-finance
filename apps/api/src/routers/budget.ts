import { addDays, monthRange } from "@krab/domain";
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
import { type Context, protectedProcedure, router } from "../trpc";

/** Préparer un budget (P2, au-delà de M+1) : échéances récurrentes générées jusqu'à la fin du mois. */
const syncMonth = (ctx: Context & { userId: string }, month: string) =>
  syncRecurring(ctx.db, ctx.userId, todayFor(ctx), {
    until: addDays(monthRange(month).endExclusive, -1),
  });

export const budgetRouter = router({
  get: protectedProcedure
    .input(monthInput)
    .query(({ ctx, input }) => getBudget(ctx.db, ctx.userId, input.month)),
  create: protectedProcedure.input(monthInput).mutation(async ({ ctx, input }) => {
    await syncMonth(ctx, input.month);
    return ensurePeriod(ctx.db, ctx.userId, input.month);
  }),
  copyFromPrevious: protectedProcedure.input(monthInput).mutation(async ({ ctx, input }) => {
    await syncMonth(ctx, input.month);
    return copyFromPrevious(ctx.db, ctx.userId, input.month);
  }),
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
