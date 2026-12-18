import {
  idInput,
  plannedExpenseCreateInput,
  plannedExpenseUpdateInput,
  projectCreateInput,
  projectUpdateInput,
} from "@krab/validation";
import { z } from "zod";
import {
  addPlannedExpense,
  createProject,
  deletePlannedExpense,
  deleteProject,
  getProject,
  listProjects,
  updatePlannedExpense,
  updateProject,
} from "../services/project";
import { protectedProcedure, router } from "../trpc";

export const projectRouter = router({
  list: protectedProcedure
    .input(
      z.object({ includeArchived: z.boolean().default(false) }).default({ includeArchived: false }),
    )
    .query(({ ctx, input }) => listProjects(ctx.db, ctx.userId, input.includeArchived)),
  get: protectedProcedure
    .input(idInput)
    .query(({ ctx, input }) => getProject(ctx.db, ctx.userId, input.id)),
  create: protectedProcedure
    .input(projectCreateInput)
    .mutation(({ ctx, input }) => createProject(ctx.db, ctx.userId, input)),
  update: protectedProcedure
    .input(projectUpdateInput)
    .mutation(({ ctx, input }) => updateProject(ctx.db, ctx.userId, input)),
  delete: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deleteProject(ctx.db, ctx.userId, input.id)),
  /** Dépenses prévues : le budget du projet en est la somme. */
  addExpense: protectedProcedure
    .input(plannedExpenseCreateInput)
    .mutation(({ ctx, input }) => addPlannedExpense(ctx.db, ctx.userId, input)),
  updateExpense: protectedProcedure
    .input(plannedExpenseUpdateInput)
    .mutation(({ ctx, input }) => updatePlannedExpense(ctx.db, ctx.userId, input)),
  deleteExpense: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deletePlannedExpense(ctx.db, ctx.userId, input.id)),
});
