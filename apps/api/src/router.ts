import { accountRouter } from "./routers/account";
import { budgetRouter } from "./routers/budget";
import { categoryRouter } from "./routers/category";
import { projectRouter } from "./routers/project";
import { statsRouter } from "./routers/stats";
import { transactionRouter } from "./routers/transaction";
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
});

export type AppRouter = typeof appRouter;
