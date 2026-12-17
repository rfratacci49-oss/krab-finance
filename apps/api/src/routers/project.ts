import { idInput, projectCreateInput, projectUpdateInput } from "@krab/validation";
import { z } from "zod";
import {
  addProjectCategory,
  createProject,
  getProject,
  listProjects,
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
  addCategory: protectedProcedure
    .input(z.object({ projectId: z.uuid(), name: z.string().trim().min(1).max(60) }))
    .mutation(({ ctx, input }) =>
      addProjectCategory(ctx.db, ctx.userId, input.projectId, input.name),
    ),
});
