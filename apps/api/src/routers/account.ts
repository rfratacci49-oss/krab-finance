import { type Database, and, asc, eq, isNull, ne, schema } from "@krab/db";
import { sum } from "@krab/domain";
import { accountCreateInput, accountUpdateInput, idInput, monthInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { exportUserData } from "../services/account-data";
import { forecast, todayFor } from "../services/recurring";
import { protectedProcedure, router } from "../trpc";

const { account, institution } = schema;

/** Une clé étrangère fournie par le client doit appartenir à l'utilisateur. */
async function assertOwnInstitution(
  db: Database,
  userId: string,
  institutionId: string | null | undefined,
) {
  if (!institutionId) return;
  const [found] = await db
    .select({ id: institution.id })
    .from(institution)
    .where(
      and(
        eq(institution.id, institutionId),
        eq(institution.userId, userId),
        isNull(institution.deletedAt),
      ),
    );
  if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "Banque introuvable" });
}

/** Compte modifiable : appartient à l'utilisateur, ni supprimé ni archivé. */
const editable = (id: string, userId: string) =>
  and(
    eq(account.id, id),
    eq(account.userId, userId),
    isNull(account.deletedAt),
    isNull(account.archivedAt),
  );

export const accountRouter = router({
  list: protectedProcedure
    .input(
      z.object({ includeArchived: z.boolean().default(false) }).default({ includeArchived: false }),
    )
    .query(({ ctx, input }) =>
      ctx.db
        .select()
        .from(account)
        .where(
          and(
            eq(account.userId, ctx.userId),
            isNull(account.deletedAt),
            input.includeArchived ? undefined : isNull(account.archivedAt),
          ),
        )
        .orderBy(asc(account.sortOrder), asc(account.createdAt)),
    ),

  netWorth: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({ balance: account.currentBalance })
      .from(account)
      .where(
        and(
          eq(account.userId, ctx.userId),
          eq(account.includeInNetWorth, true),
          isNull(account.archivedAt),
          isNull(account.deletedAt),
        ),
      );
    return { total: sum(rows.map((r) => r.balance)) };
  }),

  /** R6 : solde prévisionnel fin de mois = solde réel + Σ opérations planifiées jusqu'à cette date. */
  forecast: protectedProcedure
    .input(monthInput)
    .query(({ ctx, input }) => forecast(ctx.db, ctx.userId, input.month, todayFor(ctx))),

  create: protectedProcedure.input(accountCreateInput).mutation(async ({ ctx, input }) => {
    await assertOwnInstitution(ctx.db, ctx.userId, input.institutionId);
    return ctx.db.transaction(async (tx) => {
      if (input.isDefault) {
        await tx.update(account).set({ isDefault: false }).where(eq(account.userId, ctx.userId));
      }
      const [created] = await tx
        .insert(account)
        .values({ ...input, userId: ctx.userId, currentBalance: input.initialBalance })
        .returning();
      return created!;
    });
  }),

  update: protectedProcedure.input(accountUpdateInput).mutation(async ({ ctx, input }) => {
    const { id, ...values } = input;
    await assertOwnInstitution(ctx.db, ctx.userId, values.institutionId);
    return ctx.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(account)
        .set(values)
        .where(editable(id, ctx.userId))
        .returning();
      if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable" });
      if (values.isDefault) {
        await tx
          .update(account)
          .set({ isDefault: false })
          .where(and(eq(account.userId, ctx.userId), ne(account.id, id)));
      }
      return updated;
    });
  }),

  /**
   * RGPD (portabilité) : toutes les données de l'utilisateur connecté en JSON, montants en chaînes
   * de centimes. La suppression du compte passe par Better Auth (POST /api/auth/delete-user).
   */
  exportData: protectedProcedure.query(({ ctx }) => exportUserData(ctx.db, ctx.userId)),

  archive: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    const [archived] = await ctx.db
      .update(account)
      .set({ archivedAt: new Date(), isDefault: false })
      .where(editable(input.id, ctx.userId))
      .returning();
    if (!archived) throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable" });
    return archived;
  }),
});
