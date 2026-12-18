import {
  idInput,
  monthInput,
  recurringConfirmAllInput,
  recurringConfirmInput,
  recurringRuleCreateInput,
  recurringRuleUpdateInput,
  recurringSkipInput,
} from "@krab/validation";
import {
  confirmAll,
  confirmOccurrence,
  createRule,
  deleteRule,
  listRules,
  setRuleActive,
  skipOccurrence,
  todayFor,
  updateRule,
  upcoming,
} from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

/** Transactions récurrentes (EPIC 9). Tout est filtré par `ctx.userId`. */
export const recurringRouter = router({
  list: protectedProcedure.query(({ ctx }) => listRules(ctx.db, ctx.userId, todayFor(ctx))),
  create: protectedProcedure
    .input(recurringRuleCreateInput)
    .mutation(({ ctx, input }) => createRule(ctx.db, ctx.userId, input, todayFor(ctx))),
  update: protectedProcedure.input(recurringRuleUpdateInput).mutation(({ ctx, input }) => {
    const { id, ...rest } = input;
    return updateRule(ctx.db, ctx.userId, id, rest, todayFor(ctx));
  }),
  pause: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) =>
      setRuleActive(ctx.db, ctx.userId, input.id, false, todayFor(ctx)),
    ),
  resume: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => setRuleActive(ctx.db, ctx.userId, input.id, true, todayFor(ctx))),
  delete: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => deleteRule(ctx.db, ctx.userId, input.id)),
  upcoming: protectedProcedure
    .input(monthInput)
    .query(({ ctx, input }) => upcoming(ctx.db, ctx.userId, input.month, todayFor(ctx))),
  confirm: protectedProcedure
    .input(recurringConfirmInput)
    .mutation(({ ctx, input }) => confirmOccurrence(ctx.db, ctx.userId, input)),
  skip: protectedProcedure
    .input(recurringSkipInput)
    .mutation(({ ctx, input }) => skipOccurrence(ctx.db, ctx.userId, input.transactionId)),
  confirmAll: protectedProcedure
    .input(recurringConfirmAllInput)
    .mutation(({ ctx, input }) => confirmAll(ctx.db, ctx.userId, input, todayFor(ctx))),
});
