import type { Database } from "@krab/db";
import { TRPCError, initTRPC } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import type { Auth } from "./auth";

export interface Context {
  db: Database;
  session: Awaited<ReturnType<Auth["api"]["getSession"]>>;
}

const t = initTRPC.context<Context>().create({
  // superjson : sérialise les `bigint` (montants en centimes) sans perte.
  transformer: superjson,
  errorFormatter({ shape, error }) {
    return {
      ...shape,
      data: {
        ...shape.data,
        zodError: error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

/** Toute procédure protégée reçoit `ctx.userId` : les requêtes DOIVENT filtrer dessus. */
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Connexion requise" });
  }
  return next({ ctx: { ...ctx, userId: ctx.session.user.id, user: ctx.session.user } });
});
