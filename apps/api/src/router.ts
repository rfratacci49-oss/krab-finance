import { accountRouter } from "./routers/account";
import { categoryRouter } from "./routers/category";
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
});

export type AppRouter = typeof appRouter;
