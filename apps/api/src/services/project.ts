/** Budgets projets (éphémères) : dépensé calculé à partir des ventilations affectées au projet. */
import { and, asc, eq, inArray, isNull, ne, schema } from "@krab/db";
import { percentBasisPoints } from "@krab/domain";
import type { projectCreateInput, projectUpdateInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { type Db, type Tx, notFound, sumCents } from "./common";

const { project, projectCategory, transaction, transactionSplit } = schema;

async function spentByProject(db: Db, userId: string, projectIds: string[]) {
  if (!projectIds.length) return [];
  return db
    .select({
      projectId: transactionSplit.projectId,
      projectCategoryId: transactionSplit.projectCategoryId,
      total: sumCents(transactionSplit.amount),
    })
    .from(transactionSplit)
    .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transactionSplit.projectId, projectIds),
        isNull(transaction.deletedAt),
        ne(transaction.status, "planned"),
        inArray(transaction.type, ["expense", "refund"]),
      ),
    )
    .groupBy(transactionSplit.projectId, transactionSplit.projectCategoryId);
}

function withProgress<T extends { target: bigint }>(p: T, spent: bigint) {
  return {
    ...p,
    spent,
    remaining: p.target - spent,
    progressBp: percentBasisPoints(spent, p.target),
    overBudget: spent > p.target,
  };
}

export async function listProjects(db: Db, userId: string, includeArchived: boolean) {
  const conds = [eq(project.userId, userId), isNull(project.deletedAt)];
  if (!includeArchived) conds.push(ne(project.status, "archived"));
  const rows = await db
    .select()
    .from(project)
    .where(and(...conds))
    .orderBy(asc(project.startDate));
  const sums = await spentByProject(
    db,
    userId,
    rows.map((r) => r.id),
  );
  return rows.map((p) =>
    withProgress(p, -sums.filter((s) => s.projectId === p.id).reduce((a, s) => a + s.total, 0n)),
  );
}

export async function getProject(db: Db, userId: string, id: string) {
  const [p] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)));
  if (!p) throw notFound("Projet");
  const cats = await db
    .select()
    .from(projectCategory)
    .where(and(eq(projectCategory.projectId, id), isNull(projectCategory.deletedAt)))
    .orderBy(asc(projectCategory.sortOrder));
  const sums = await spentByProject(db, userId, [id]);
  const spentOf = (catId: string | null) =>
    -sums.filter((s) => s.projectCategoryId === catId).reduce((a, s) => a + s.total, 0n);
  return {
    ...withProgress(p, -sums.reduce((a, s) => a + s.total, 0n)),
    categories: cats.map((c) => ({ ...c, spent: spentOf(c.id) })),
    uncategorizedSpent: spentOf(null),
  };
}

export async function createProject(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  input: z.output<typeof projectCreateInput>,
) {
  const { categories, ...values } = input;
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(project)
      .values({
        ...values,
        userId,
        description: values.description ?? null,
        endDate: values.endDate ?? null,
        color: values.color ?? null,
      })
      .returning();
    if (categories.length) {
      await tx
        .insert(projectCategory)
        .values(categories.map((name, i) => ({ projectId: created!.id, name, sortOrder: i })));
    }
    return created!;
  });
}

export async function updateProject(
  db: Db,
  userId: string,
  input: z.output<typeof projectUpdateInput>,
) {
  const { id, ...values } = input;
  const [current] = await db
    .select({ startDate: project.startDate, endDate: project.endDate })
    .from(project)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)));
  if (!current) throw notFound("Projet");
  const start = values.startDate ?? current.startDate;
  const end = values.endDate === undefined ? current.endDate : values.endDate;
  if (end && end < start) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "La date de fin doit suivre la date de début",
    });
  }
  const [updated] = await db
    .update(project)
    .set(values)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)))
    .returning();
  if (!updated) throw notFound("Projet");
  return updated;
}

export async function addProjectCategory(db: Db, userId: string, projectId: string, name: string) {
  await getProject(db, userId, projectId);
  const [created] = await db.insert(projectCategory).values({ projectId, name }).returning();
  return created!;
}
