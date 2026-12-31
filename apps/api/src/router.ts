import { accountRouter } from "./routers/account";
import { bankImportRouter } from "./routers/bank-import";
import { budgetRouter } from "./routers/budget";
import { categoryRouter } from "./routers/category";
import { goalRouter } from "./routers/goal";
import { paymentMethodRouter } from "./routers/payment-method";
import { projectRouter } from "./routers/project";
import { recurringRouter } from "./routers/recurring";
import { statsRouter } from "./routers/stats";
import { transactionRouter } from "./routers/transaction";
import { widgetTokenRouter } from "./routers/widget-token";
import { protectedProcedure, publicProcedure, router } from "./trpc";

export const appRouter = router({
  health: publicProcedure.query(() => ({ status: "ok" as const })),
  me: protectedProcedure.query(({ ctx }) => ({
    id: ctx.user.id,
    name: ctx.user.name,
    email: ctx.user.email,
  })),
  account: accountRouter,
  category: categoryRouter,
  transaction: transactionRouter,
  budget: budgetRouter,
  project: projectRouter,
  stats: statsRouter,
  paymentMethod: paymentMethodRouter,
  recurring: recurringRouter,
  goal: goalRouter,
  widgetToken: widgetTokenRouter,
  bankImport: bankImportRouter,
});

export type AppRouter = typeof appRouter;
