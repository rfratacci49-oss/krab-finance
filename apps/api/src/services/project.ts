/**
 * Projets et enveloppes (budgets hors mois). Un projet vise un moment précis ; une enveloppe est
 * une réserve sans date de fin, utilisable n'importe quand. Le calcul est le même pour les deux. Pas de budget fixe : le budget d'un projet est la somme de ses
 * dépenses prévues (table `project_category`) ; le dépensé est calculé à partir des ventilations
 * affectées au projet, rattachées ou non à une dépense prévue.
 */
import { and, asc, eq, inArray, isNull, lte, ne, schema, sql } from "@krab/db";
import { percentBasisPoints } from "@krab/domain";
import type {
  plannedExpenseCreateInput,
  plannedExpenseUpdateInput,
  projectCreateInput,
  projectUpdateInput,
} from "@krab/validation";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { type Db, type Tx, audit, notFound, sumCents } from "./common";
import { todayInParis } from "./recurring";

/** Ventilations (de l'utilisateur) : sous-requête de filtrage par propriétaire. */
const userTransactions = (db: Db, userId: string) =>
  db.select({ id: transaction.id }).from(transaction).where(eq(transaction.userId, userId));

const {
  budgetLine,
  budgetPeriod,
  project,
  projectCategory,
  recurringRule,
  savingsGoal,
  transaction,
  transactionSplit,
} = schema;

type DbWithTx = Db & { transaction: Tx["transaction"] };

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

/** Budget de chaque projet = Σ des dépenses prévues non supprimées (centimes). */
async function plannedByProject(db: Db, projectIds: string[]) {
  if (!projectIds.length) return new Map<string, bigint>();
  const rows = await db
    .select({ projectId: projectCategory.projectId, total: sumCents(projectCategory.planned) })
    .from(projectCategory)
    .where(and(inArray(projectCategory.projectId, projectIds), isNull(projectCategory.deletedAt)))
    .groupBy(projectCategory.projectId);
  return new Map(rows.map((r) => [r.projectId, r.total]));
}

/**
 * Versements du budget mensuel dans chaque enveloppe, jusqu'au mois en cours inclus (un budget
 * préparé pour un mois futur n'a pas encore rempli l'enveloppe).
 */
async function contributedByEnvelope(db: Db, userId: string, projectIds: string[]) {
  if (!projectIds.length) return new Map<string, bigint>();
  const currentMonth = `${todayInParis().slice(0, 7)}-01`;
  const rows = await db
    .select({ projectId: budgetLine.projectId, total: sumCents(budgetLine.planned) })
    .from(budgetLine)
    .innerJoin(budgetPeriod, eq(budgetPeriod.id, budgetLine.budgetPeriodId))
    .where(
      and(
        eq(budgetPeriod.userId, userId),
        isNull(budgetPeriod.deletedAt),
        isNull(budgetLine.deletedAt),
        lte(budgetPeriod.month, currentMonth),
        inArray(budgetLine.projectId, projectIds),
      ),
    )
    .groupBy(budgetLine.projectId);
  return new Map(rows.map((r) => [r.projectId!, r.total]));
}

function withProgress<T>(p: T, planned: bigint, contributed: bigint, spent: bigint) {
  const target = planned + contributed;
  return {
    ...p,
    /** Total prévu : Σ des dépenses prévues (montants réservés), + versements du budget (enveloppe). */
    target,
    /** Versements du budget mensuel (enveloppes uniquement, 0 pour un projet). */
    contributed,
    spent,
    remaining: target - spent,
    progressBp: percentBasisPoints(spent, target),
    overBudget: spent > target,
  };
}

async function findProject(db: Db, userId: string, id: string) {
  const [p] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)));
  if (!p) throw notFound("Projet");
  return p;
}

/** Une enveloppe est disponible (`active`) ou archivée : les autres statuts n'ont pas de sens. */
function envelopeStatus<S extends string>(status: S) {
  return status === "archived" ? ("archived" as const) : ("active" as const);
}

export async function listProjects(db: Db, userId: string, includeArchived: boolean) {
  const conds = [eq(project.userId, userId), isNull(project.deletedAt)];
  if (!includeArchived) conds.push(ne(project.status, "archived"));
  const rows = await db
    .select()
    .from(project)
    .where(and(...conds))
    .orderBy(asc(project.startDate));
  const ids = rows.map((r) => r.id);
  const [sums, planned, contributed] = await Promise.all([
    spentByProject(db, userId, ids),
    plannedByProject(db, ids),
    contributedByEnvelope(
      db,
      userId,
      rows.filter((r) => r.kind === "envelope").map((r) => r.id),
    ),
  ]);
  return rows.map((p) =>
    withProgress(
      p,
      planned.get(p.id) ?? 0n,
      contributed.get(p.id) ?? 0n,
      -sums.filter((s) => s.projectId === p.id).reduce((a, s) => a + s.total, 0n),
    ),
  );
}

export async function getProject(db: Db, userId: string, id: string) {
  const p = await findProject(db, userId, id);
  const items = await db
    .select()
    .from(projectCategory)
    .where(and(eq(projectCategory.projectId, id), isNull(projectCategory.deletedAt)))
    .orderBy(asc(projectCategory.sortOrder), asc(projectCategory.createdAt));
  const sums = await spentByProject(db, userId, [id]);
  const spentOf = (itemId: string | null) =>
    -sums.filter((s) => s.projectCategoryId === itemId).reduce((a, s) => a + s.total, 0n);
  const planned = items.reduce((a, e) => a + e.planned, 0n);
  const contributed =
    p.kind === "envelope" ? ((await contributedByEnvelope(db, userId, [id])).get(id) ?? 0n) : 0n;
  return {
    ...withProgress(p, planned, contributed, -sums.reduce((a, s) => a + s.total, 0n)),
    expenses: items.map((e) => {
      const spent = spentOf(e.id);
      return { ...e, spent, remaining: e.planned - spent };
    }),
    /** Dépenses du projet rattachées à aucune dépense prévue. */
    unplannedSpent: spentOf(null),
  };
}

export async function createProject(
  db: DbWithTx,
  userId: string,
  input: z.output<typeof projectCreateInput>,
) {
  const { expenses, ...values } = input;
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(project)
      .values({
        ...values,
        // Une enveloppe n'a pas de cycle de vie : disponible (active) ou archivée.
        status: values.kind === "envelope" ? envelopeStatus(values.status) : values.status,
        userId,
        description: values.description ?? null,
        endDate: values.endDate ?? null,
        color: values.color ?? null,
      })
      .returning();
    if (expenses.length) {
      await tx.insert(projectCategory).values(
        expenses.map((e, i) => ({
          projectId: created!.id,
          name: e.name,
          planned: e.amount,
          sortOrder: i,
        })),
      );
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
  const current = await findProject(db, userId, id);
  const kind = values.kind ?? current.kind;
  const start = values.startDate ?? current.startDate;
  let end = values.endDate === undefined ? current.endDate : values.endDate;
  if (kind === "envelope") {
    if (values.endDate) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Une enveloppe n'a pas de date de fin" });
    }
    // Une enveloppe est une réserve sans échéance : la date de fin d'un ancien projet tombe.
    end = null;
    values.endDate = null;
    values.status = envelopeStatus(values.status ?? current.status);
  }
  if (end && end < start) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "La date de fin doit suivre la date de début",
    });
  }
  if (current.kind === "envelope" && kind === "project") {
    const [fed] = await db
      .select({ id: budgetLine.id })
      .from(budgetLine)
      .where(and(eq(budgetLine.projectId, id), isNull(budgetLine.deletedAt)))
      .limit(1);
    if (fed) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Cette enveloppe est alimentée par le budget mensuel : retire d'abord ses versements.",
      });
    }
  }
  const [updated] = await db
    .update(project)
    .set(values)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)))
    .returning();
  if (!updated) throw notFound("Projet");
  return updated;
}

/**
 * Suppression (logique) d'un projet. Les opérations affectées au projet sont conservées : elles
 * restent dans les soldes, budgets mensuels et statistiques, simplement sans projet. Les objectifs
 * d'épargne qui le finançaient sont détachés. Les règles récurrentes qui y pointent se mettent en
 * pause à la génération suivante (« projet indisponible »).
 */
export async function deleteProject(db: DbWithTx, userId: string, id: string) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const [row] = await tx
      .update(project)
      .set({ deletedAt: now })
      .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)))
      .returning({ id: project.id, name: project.name });
    if (!row) throw notFound("Projet");
    // Le projet appartient à l'utilisateur : seules ses ventilations peuvent y être rattachées.
    const detached = await tx
      .update(transactionSplit)
      .set({ projectId: null, projectCategoryId: null })
      .where(
        and(
          eq(transactionSplit.projectId, id),
          inArray(transactionSplit.transactionId, userTransactions(tx, userId)),
        ),
      )
      .returning({ id: transactionSplit.id });
    await tx
      .update(savingsGoal)
      .set({ projectId: null })
      .where(and(eq(savingsGoal.projectId, id), eq(savingsGoal.userId, userId)));
    // Les versements du budget vers l'enveloppe deviennent des lignes libres (montant conservé).
    await tx
      .update(budgetLine)
      .set({ projectId: null })
      .where(
        and(
          eq(budgetLine.projectId, id),
          inArray(
            budgetLine.budgetPeriodId,
            tx
              .select({ id: budgetPeriod.id })
              .from(budgetPeriod)
              .where(eq(budgetPeriod.userId, userId)),
          ),
        ),
      );
    await tx
      .update(projectCategory)
      .set({ deletedAt: now })
      .where(and(eq(projectCategory.projectId, id), isNull(projectCategory.deletedAt)));
    await audit(tx, userId, "project", id, "delete", {
      name: row.name,
      detachedSplits: detached.length,
    });
    return { id, deleted: true as const };
  });
}

// ── Dépenses prévues ─────────────────────────────────────────────────────────

async function findPlannedExpense(db: Db, userId: string, id: string) {
  const [row] = await db
    .select({ id: projectCategory.id, projectId: projectCategory.projectId })
    .from(projectCategory)
    .innerJoin(project, eq(project.id, projectCategory.projectId))
    .where(
      and(
        eq(projectCategory.id, id),
        isNull(projectCategory.deletedAt),
        eq(project.userId, userId),
        isNull(project.deletedAt),
      ),
    );
  if (!row) throw notFound("Dépense prévue");
  return row;
}

export async function addPlannedExpense(
  db: Db,
  userId: string,
  input: z.output<typeof plannedExpenseCreateInput>,
) {
  await findProject(db, userId, input.projectId);
  const [{ maxOrder }] = (await db
    .select({ maxOrder: sql<number>`coalesce(max(${projectCategory.sortOrder}), -1)::int` })
    .from(projectCategory)
    .where(eq(projectCategory.projectId, input.projectId))) as [{ maxOrder: number }];
  const [created] = await db
    .insert(projectCategory)
    .values({
      projectId: input.projectId,
      name: input.name,
      planned: input.amount,
      sortOrder: maxOrder + 1,
    })
    .returning();
  return created!;
}

export async function updatePlannedExpense(
  db: Db,
  userId: string,
  input: z.output<typeof plannedExpenseUpdateInput>,
) {
  await findPlannedExpense(db, userId, input.id);
  const [updated] = await db
    .update(projectCategory)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.amount !== undefined ? { planned: input.amount } : {}),
    })
    .where(and(eq(projectCategory.id, input.id), isNull(projectCategory.deletedAt)))
    .returning();
  if (!updated) throw notFound("Dépense prévue");
  return updated;
}

/**
 * Suppression d'une dépense prévue : le budget du projet baisse d'autant. Les opérations qui y
 * étaient rattachées restent affectées au projet, « hors dépense prévue ».
 */
export async function deletePlannedExpense(db: DbWithTx, userId: string, id: string) {
  return db.transaction(async (tx) => {
    const row = await findPlannedExpense(tx, userId, id);
    await tx
      .update(projectCategory)
      .set({ deletedAt: new Date() })
      .where(eq(projectCategory.id, row.id));
    await tx
      .update(transactionSplit)
      .set({ projectCategoryId: null })
      .where(
        and(
          eq(transactionSplit.projectCategoryId, row.id),
          inArray(transactionSplit.transactionId, userTransactions(tx, userId)),
        ),
      );
    await detachFromRecurringTemplates(tx, userId, row.id);
    return { id: row.id, deleted: true as const };
  });
}

/**
 * Les modèles des règles récurrentes qui visaient la dépense prévue la perdent (le projet reste) :
 * sans cela, la règle se mettrait en pause à la génération suivante.
 */
async function detachFromRecurringTemplates(tx: Db, userId: string, expenseId: string) {
  const rules = await tx
    .select({ id: recurringRule.id, template: recurringRule.template })
    .from(recurringRule)
    .where(and(eq(recurringRule.userId, userId), isNull(recurringRule.deletedAt)));
  const strip = (o: Record<string, unknown>) =>
    o.projectCategoryId === expenseId ? { ...o, projectCategoryId: null } : o;
  for (const r of rules) {
    if (!r.template || typeof r.template !== "object") continue;
    const t = r.template as Record<string, unknown>;
    const next = strip({
      ...t,
      ...(Array.isArray(t.splits)
        ? { splits: (t.splits as Record<string, unknown>[]).map(strip) }
        : {}),
    });
    if (JSON.stringify(next) !== JSON.stringify(t)) {
      await tx.update(recurringRule).set({ template: next }).where(eq(recurringRule.id, r.id));
    }
  }
}
