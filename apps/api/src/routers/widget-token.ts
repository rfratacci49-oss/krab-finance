import { idInput } from "@krab/validation";
import { createWidgetToken, listWidgetTokens, revokeWidgetToken } from "../services/widget-token";
import { protectedProcedure, router } from "../trpc";

/** Jetons de widget, gérés depuis une session. Un jeton ne donne accès à aucune de ces procédures. */
export const widgetTokenRouter = router({
  list: protectedProcedure.query(({ ctx }) => listWidgetTokens(ctx.db, ctx.userId)),
  /** `token` n'est renvoyé qu'ici, une seule fois. */
  create: protectedProcedure.mutation(({ ctx }) => createWidgetToken(ctx.db, ctx.userId)),
  revoke: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => revokeWidgetToken(ctx.db, ctx.userId, input.id)),
});
