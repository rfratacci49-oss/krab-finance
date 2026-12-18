import {
  goalArchiveInput,
  goalCompleteInput,
  goalCreateInput,
  goalListInput,
  goalReorderInput,
  goalSuggestRecurringInput,
  goalUpdateInput,
  idInput,
} from "@krab/validation";
import {
  archiveGoal,
  completeGoal,
  createGoal,
  deleteGoal,
  getGoal,
  listGoals,
  reorderGoals,
  suggestRecurring,
  updateGoal,
} from "../services/goal";
import { todayFor } from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

/** Objectifs d'épargne. Tout est filtré par `ctx.userId` ; aucune procédure n'écrit d'opération. */
export const goalRouter = router({
  list: protectedProcedure
    .input(goalListInput)
    .query(({ ctx, input }) => listGoals(ctx.db, ctx.userId, todayFor(ctx), input)),
  get: protectedProcedure
    .input(idInput)
    .query(({ ctx, input }) => getGoal(ctx.db, ctx.userId, input.id, todayFor(ctx))),
  create: protectedProcedure
    .input(goalCreateInput)
    .mutation(({ ctx, input }) => createGoal(ctx.db, ctx.userId, input, todayFor(ctx))),
  update: protectedProcedure
    .input(goalUpdateInput)
    .mutation(({ ctx, input }) => updateGoal(ctx.db, ctx.userId, input, todayFor(ctx))),
  reorder: protectedProcedure
    .input(goalReorderInput)
    .mutation(({ ctx, input }) => reorderGoals(ctx.db, ctx.userId, input.ids, todayFor(ctx))),
  archive: protectedProcedure
    .input(goalArchiveInput)
    .mutation(({ ctx, input }) =>
      archiveGoal(ctx.db, ctx.userId, input.id, input.archived, todayFor(ctx)),
    ),
  complete: protectedProcedure
    .input(goalCompleteInput)
    .mutation(({ ctx, input }) =>
      completeGoal(ctx.db, ctx.userId, input.id, input.completed, todayFor(ctx)),
    ),
  delete: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deleteGoal(ctx.db, ctx.userId, input.id)),
  /** Modèle de virement mensuel pour `recurring.create` ; ne crée rien. */
  suggestRecurring: protectedProcedure
    .input(goalSuggestRecurringInput)
    .query(({ ctx, input }) => suggestRecurring(ctx.db, ctx.userId, input, todayFor(ctx))),
});
