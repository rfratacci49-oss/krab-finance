import { and, asc, eq, isNull, schema } from "@krab/db";
import { protectedProcedure, router } from "../trpc";

const { category } = schema;

export const categoryRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.db
      .select()
      .from(category)
      .where(
        and(
          eq(category.userId, ctx.userId),
          isNull(category.deletedAt),
          isNull(category.archivedAt),
        ),
      )
      .orderBy(asc(category.sortOrder)),
  ),
});
