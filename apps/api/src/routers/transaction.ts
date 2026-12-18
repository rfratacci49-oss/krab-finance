import {
  balanceAdjustmentInput,
  idInput,
  isoDate,
  transactionCreateInput,
  transactionListInput,
  transactionUpdateInput,
  transferCreateInput,
} from "@krab/validation";
import { z } from "zod";
import {
  adjustBalance,
  createTransaction,
  createTransfer,
  deleteTransaction,
  duplicateTransaction,
  getTransaction,
  listTransactions,
  restoreTransaction,
  updateTransaction,
} from "../services/ledger";
import { protectedProcedure, router } from "../trpc";

export const transactionRouter = router({
  list: protectedProcedure
    .input(transactionListInput)
    .query(({ ctx, input }) => listTransactions(ctx.db, ctx.userId, input)),
  get: protectedProcedure
    .input(idInput)
    .query(({ ctx, input }) => getTransaction(ctx.db, ctx.userId, input.id)),
  create: protectedProcedure
    .input(transactionCreateInput)
    .mutation(({ ctx, input }) => createTransaction(ctx.db, ctx.userId, input)),
  update: protectedProcedure.input(transactionUpdateInput).mutation(({ ctx, input }) => {
    const { id, ...rest } = input;
    return updateTransaction(ctx.db, ctx.userId, id, rest);
  }),
  delete: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deleteTransaction(ctx.db, ctx.userId, input.id)),
  restore: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => restoreTransaction(ctx.db, ctx.userId, input.id)),
  duplicate: protectedProcedure
    .input(z.object({ id: z.uuid(), date: isoDate }))
    .mutation(({ ctx, input }) => duplicateTransaction(ctx.db, ctx.userId, input.id, input.date)),
  transfer: protectedProcedure
    .input(transferCreateInput)
    .mutation(({ ctx, input }) => createTransfer(ctx.db, ctx.userId, input)),
  adjustBalance: protectedProcedure
    .input(balanceAdjustmentInput)
    .mutation(({ ctx, input }) => adjustBalance(ctx.db, ctx.userId, input)),
});
