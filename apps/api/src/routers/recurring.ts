import {
  idInput,
  monthInput,
  recurringConfirmAllInput,
  recurringConfirmInput,
  recurringRuleCreateInput,
  recurringRuleUpdateInput,
  recurringSkipInput,
  recurringSyncInput,
} from "@krab/validation";
import { addDays, monthRange } from "@krab/domain";
import {
  confirmAll,
  confirmOccurrence,
  createRule,
  deleteRule,
  listRules,
  setRuleActive,
  skipOccurrence,
  syncRecurring,
  todayFor,
  updateRule,
  upcoming,
} from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

/** Transactions récurrentes (EPIC 9). Tout est filtré par `ctx.userId`. */
export const recurringRouter = router({
  /**
   * Seule écriture « de fond » : génère les échéances (jusqu'à M+1, ou jusqu'à `month`) et valide
   * celles des règles autoPost arrivées. Appelée par les clients à l'ouverture et au retour au
   * premier plan ; idempotente et peu coûteuse s'il n'y a rien à faire.
   */
  sync: protectedProcedure.input(recurringSyncInput).mutation(({ ctx, input }) =>
    syncRecurring(ctx.db, ctx.userId, todayFor(ctx), {
      until: input?.month ? addDays(monthRange(input.month).endExclusive, -1) : undefined,
    }),
  ),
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
