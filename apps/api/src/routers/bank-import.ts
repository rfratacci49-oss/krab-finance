import { importCommitInput, importPreviewInput } from "@krab/validation";
import { commitImport, previewImport } from "../services/bank-import";
import { protectedProcedure, router } from "../trpc";

/** Import de relevés CSV. L'aperçu est une mutation : ses lots de lignes dépassent une URL. */
export const bankImportRouter = router({
  preview: protectedProcedure
    .input(importPreviewInput)
    .mutation(({ ctx, input }) => previewImport(ctx.db, ctx.userId, input)),
  commit: protectedProcedure
    .input(importCommitInput)
    .mutation(({ ctx, input }) => commitImport(ctx.db, ctx.userId, input)),
});
