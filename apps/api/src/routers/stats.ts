import { evolutionInput, monthInput } from "@krab/validation";
import { evolution, monthOverview } from "../services/stats";
import { syncRecurring, todayFor } from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

export const statsRouter = router({
  month: protectedProcedure.input(monthInput).query(async ({ ctx, input }) => {
    await syncRecurring(ctx.db, ctx.userId, todayFor(ctx));
    return monthOverview(ctx.db, ctx.userId, input.month);
  }),
  evolution: protectedProcedure
    .input(evolutionInput)
    .query(({ ctx, input }) => evolution(ctx.db, ctx.userId, input.endMonth, input.months)),
});
