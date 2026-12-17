import { evolutionInput, monthInput } from "@krab/validation";
import { evolution, monthOverview } from "../services/stats";
import { protectedProcedure, router } from "../trpc";

export const statsRouter = router({
  month: protectedProcedure
    .input(monthInput)
    .query(({ ctx, input }) => monthOverview(ctx.db, ctx.userId, input.month)),
  evolution: protectedProcedure
    .input(evolutionInput)
    .query(({ ctx, input }) => evolution(ctx.db, ctx.userId, input.endMonth, input.months)),
});
