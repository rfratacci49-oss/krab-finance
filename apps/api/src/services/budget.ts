/** Budgets mensuels : le consommé est toujours recalculé à partir des ventilations (ADR 0005). */
import { and, asc, desc, eq, isNull, lt, schema } from "@krab/db";
import { type BudgetLineState, budgetLineState, monthlyPlan, previousMonth } from "@krab/domain";
import type { budgetLineInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { savingsByAccount, sumsByCategory } from "./aggregates";
import { type Db, type Tx, assertOwned, notFound } from "./common";

const { budgetPeriod, budgetLine, category, project } = schema;
const firstDay = (month: string) => `${month}-01`;

/** `envelope` : versement du mois dans une enveloppe (ligne liée à un projet de genre enveloppe). */
type LineGroup = "income" | "fixed" | "variable" | "savings" | "envelope";

async function findPeriod(db: Db, userId: string, month: string) {
  const [p] = await db
    .select()
    .from(budgetPeriod)
    .where(
      and(
        eq(budgetPeriod.userId, userId),
        eq(budgetPeriod.month, firstDay(month)),
        isNull(budgetPeriod.deletedAt),
      ),
    );
  return p ?? null;
}

async function linesWithCategory(db: Db, periodId: string) {
  return db
    .select({
      line: budgetLine,
      categoryGroup: category.group,
      categoryKind: category.kind,
      categoryName: category.name,
    })
    .from(budgetLine)
    .leftJoin(category, eq(category.id, budgetLine.categoryId))
    .where(and(eq(budgetLine.budgetPeriodId, periodId), isNull(budgetLine.deletedAt)))
    .orderBy(asc(budgetLine.sortOrder), asc(budgetLine.createdAt));
}

/** Consommé brut des lignes d'un mois (sans report). */
async function consumedFor(
  db: Db,
  userId: string,
  month: string,
  lines: Awaited<ReturnType<typeof linesWithCategory>>,
) {
  const sums = await sumsByCategory(db, userId, month, { forMonthlyBudget: true });
  const savingsMap = await savingsByAccount(db, userId, month);
  const totalSavings = [...savingsMap.values()].reduce((a, v) => a + v, 0n);
  // Épargne : une ligne liée à un compte suit ce compte ; la première ligne sans compte suit le reste
  // (jamais deux fois le même transfert).
  const savingsLines = lines.filter((l) => l.categoryGroup === "savings");
  const attributed = savingsLines
    .filter((l) => l.line.accountId)
    .reduce((a, l) => a + (savingsMap.get(l.line.accountId!) ?? 0n), 0n);
  const globalSavingsLineId = savingsLines.find((l) => !l.line.accountId)?.line.id;
  // Sous-catégories ayant leur propre ligne : exclues de la ligne de la catégorie parente.
  const ownLine = new Set(lines.map((l) => l.line.categoryId).filter(Boolean));
  const result = new Map<string, bigint>();
  for (const { line, categoryGroup, categoryKind } of lines) {
    // Versement dans une enveloppe : l'argent est mis de côté dès qu'il est budgété.
    if (line.projectId) {
      result.set(line.id, line.planned);
      continue;
    }
    if (!line.categoryId) {
      result.set(line.id, 0n);
      continue;
    }
    if (categoryGroup === "savings") {
      result.set(
        line.id,
        line.accountId
          ? (savingsMap.get(line.accountId) ?? 0n)
          : line.id === globalSavingsLineId
            ? totalSavings - attributed
            : 0n,
      );
      continue;
    }
    const signed = sums
      .filter(
        (s) =>
          s.categoryId === line.categoryId ||
          (s.parentId === line.categoryId && !ownLine.has(s.categoryId)),
      )
      .reduce((a, s) => a + s.total, 0n);
    result.set(line.id, categoryKind === "income" ? signed : -signed);
  }
  return { consumed: result, sums };
}

export async function getBudget(db: Db, userId: string, month: string) {
  const period = await findPeriod(db, userId, month);
  if (!period) return null;
  const lines = await linesWithCategory(db, period.id);
  const { consumed, sums } = await consumedFor(db, userId, month, lines);

  // Report du mois précédent (un niveau) pour les lignes qui l'activent.
  const carry = new Map<string, bigint>();
  if (lines.some((l) => l.line.rollover !== "none")) {
    const prevMonth = previousMonth(month);
    const prev = await findPeriod(db, userId, prevMonth);
    if (prev) {
      const prevLines = await linesWithCategory(db, prev.id);
      const prevConsumed = (await consumedFor(db, userId, prevMonth, prevLines)).consumed;
      for (const { line } of lines) {
        if (line.rollover === "none" || !line.categoryId || line.projectId) continue;
        const p = prevLines.find((x) => x.line.categoryId === line.categoryId);
        if (!p) continue;
        const remaining = p.line.planned - (prevConsumed.get(p.line.id) ?? 0n);
        if (line.rollover === "carry_overspent" || remaining > 0n) carry.set(line.id, remaining);
      }
    }
  }

  const items = lines.map(({ line, categoryGroup, categoryName }) => {
    const group: LineGroup = line.projectId
      ? "envelope"
      : categoryGroup === "income" || categoryGroup === "fixed" || categoryGroup === "savings"
        ? categoryGroup
        : "variable";
    const state: BudgetLineState = budgetLineState({
      planned: line.planned,
      consumed: consumed.get(line.id) ?? 0n,
      carryOver: carry.get(line.id) ?? 0n,
    });
    // L'alerte « bientôt épuisé » n'a de sens que pour les enveloppes de dépenses variables :
    // une charge fixe payée à 100 % est normale, un revenu ou une épargne au-delà du prévu est une bonne nouvelle.
    if (group === "income" || group === "savings" || group === "envelope") state.status = "ok";
    if (group === "fixed" && state.status === "warning") state.status = "ok";
    return {
      ...line,
      group,
      categoryName,
      consumed: consumed.get(line.id) ?? 0n,
      carryOver: carry.get(line.id) ?? 0n,
      ...state,
    };
  });

  const sumPlanned = (g: (x: (typeof items)[number]) => boolean) =>
    items.filter(g).reduce((a, x) => a + x.planned, 0n);
  const expectedIncome = period.expectedIncome ?? sumPlanned((x) => x.group === "income");
  const fixedCharges = sumPlanned((x) => x.group === "fixed");
  const allocated = sumPlanned((x) => x.group !== "income");
  const plan = monthlyPlan({ expectedIncome, fixedCharges, allocated });

  // Dépenses sans ligne de budget (catégories non budgétées).
  const budgeted = new Set(items.map((i) => i.categoryId).filter(Boolean));
  const unbudgeted = sums
    .filter(
      (s) =>
        s.total < 0n && !budgeted.has(s.categoryId) && !(s.parentId && budgeted.has(s.parentId)),
    )
    .reduce((a, s) => a - s.total, 0n);

  const variable = items.filter((x) => x.group === "variable");
  return {
    period,
    lines: items,
    summary: {
      expectedIncome,
      fixedCharges,
      allocated,
      ...plan,
      unbudgeted,
      /** Reste à dépenser : Σ restants positifs des enveloppes variables. */
      leftToSpend: variable.reduce((a, x) => a + (x.remaining > 0n ? x.remaining : 0n), 0n),
      variablePlanned: variable.reduce((a, x) => a + x.available, 0n),
      variableConsumed: variable.reduce((a, x) => a + x.consumed, 0n),
    },
  };
}

export async function ensurePeriod(db: Db, userId: string, month: string) {
  const existing = await findPeriod(db, userId, month);
  if (existing) return existing;
  const [created] = await db
    .insert(budgetPeriod)
    .values({ userId, month: firstDay(month), status: "active" })
    .onConflictDoNothing()
    .returning();
  return created ?? (await findPeriod(db, userId, month))!;
}

/** Reprend les lignes du dernier mois budgété avant `month` (montants, catégories, options ; pas les dépenses). */
export async function copyFromPrevious(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  month: string,
) {
  return db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(budgetPeriod)
      .where(
        and(
          eq(budgetPeriod.userId, userId),
          lt(budgetPeriod.month, firstDay(month)),
          isNull(budgetPeriod.deletedAt),
        ),
      )
      .orderBy(desc(budgetPeriod.month))
      .limit(1);
    if (!source) throw notFound("Budget précédent");
    const target = await ensurePeriod(tx, userId, month);
    const existing = await tx
      .select({
        categoryId: budgetLine.categoryId,
        projectId: budgetLine.projectId,
        name: budgetLine.name,
      })
      .from(budgetLine)
      .where(and(eq(budgetLine.budgetPeriodId, target.id), isNull(budgetLine.deletedAt)));
    const srcLines = await tx
      .select()
      .from(budgetLine)
      .where(and(eq(budgetLine.budgetPeriodId, source.id), isNull(budgetLine.deletedAt)));
    // Versements vers une enveloppe supprimée ou redevenue projet : non repris.
    const envelopes = new Set(
      (
        await tx
          .select({ id: project.id })
          .from(project)
          .where(
            and(
              eq(project.userId, userId),
              eq(project.kind, "envelope"),
              isNull(project.deletedAt),
            ),
          )
      ).map((p) => p.id),
    );
    const toCopy = srcLines.filter(
      (l) =>
        (!l.projectId || envelopes.has(l.projectId)) &&
        !existing.some((e) =>
          l.projectId
            ? e.projectId === l.projectId
            : l.categoryId
              ? e.categoryId === l.categoryId
              : !e.projectId && e.name === l.name,
        ),
    );
    if (toCopy.length) {
      await tx.insert(budgetLine).values(
        toCopy.map((l) => ({
          budgetPeriodId: target.id,
          budgetGroupId: l.budgetGroupId,
          categoryId: l.categoryId,
          accountId: l.accountId,
          projectId: l.projectId,
          name: l.name,
          planned: l.planned,
          rollover: l.rollover,
          color: l.color,
          note: l.note,
          sortOrder: l.sortOrder,
        })),
      );
    }
    await tx
      .update(budgetPeriod)
      .set({
        copiedFromId: source.id,
        expectedIncome: target.expectedIncome ?? source.expectedIncome,
      })
      .where(eq(budgetPeriod.id, target.id));
    return { copied: toCopy.length, from: source.month };
  });
}

export async function upsertLine(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  input: z.output<typeof budgetLineInput>,
) {
  return db.transaction(async (tx) => {
    await assertOwned(tx, userId, "category", [input.categoryId], { allowArchived: true });
    await assertOwned(tx, userId, "account", [input.accountId]);
    if (input.projectId) await assertEnvelope(tx, userId, input.projectId);
    const period = await ensurePeriod(tx, userId, input.month);
    const values = {
      name: input.name,
      categoryId: input.projectId ? null : (input.categoryId ?? null),
      accountId: input.accountId ?? null,
      projectId: input.projectId ?? null,
      planned: input.planned,
      // Un versement est mis de côté en entier : pas de reliquat à reporter.
      rollover: input.projectId ? ("none" as const) : input.rollover,
      color: input.color ?? null,
      note: input.note ?? null,
    };
    if (input.id) {
      const [updated] = await tx
        .update(budgetLine)
        .set(values)
        .where(
          and(
            eq(budgetLine.id, input.id),
            eq(budgetLine.budgetPeriodId, period.id),
            isNull(budgetLine.deletedAt),
          ),
        )
        .returning();
      if (!updated) throw notFound("Ligne de budget");
      return updated;
    }
    const count = (
      await tx
        .select({ id: budgetLine.id })
        .from(budgetLine)
        .where(eq(budgetLine.budgetPeriodId, period.id))
    ).length;
    const [created] = await tx
      .insert(budgetLine)
      .values({ ...values, budgetPeriodId: period.id, sortOrder: count })
      .returning();
    return created!;
  });
}

/** Seule une enveloppe (non supprimée, de l'utilisateur) peut être alimentée par le budget. */
async function assertEnvelope(db: Db, userId: string, id: string) {
  const [row] = await db
    .select({ kind: project.kind })
    .from(project)
    .where(and(eq(project.id, id), eq(project.userId, userId), isNull(project.deletedAt)));
  if (!row) throw notFound("Enveloppe");
  if (row.kind !== "envelope") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Seule une enveloppe peut être alimentée par le budget du mois",
    });
  }
}

export async function deleteLine(db: Db, userId: string, id: string) {
  const owned = await db
    .select({ id: budgetLine.id })
    .from(budgetLine)
    .innerJoin(budgetPeriod, eq(budgetPeriod.id, budgetLine.budgetPeriodId))
    .where(
      and(eq(budgetLine.id, id), eq(budgetPeriod.userId, userId), isNull(budgetLine.deletedAt)),
    );
  if (!owned.length) throw notFound("Ligne de budget");
  await db.update(budgetLine).set({ deletedAt: new Date() }).where(eq(budgetLine.id, id));
  return { id };
}

export async function setExpectedIncome(
  db: Db,
  userId: string,
  month: string,
  amount: bigint | null,
) {
  const period = await ensurePeriod(db, userId, month);
  await db
    .update(budgetPeriod)
    .set({ expectedIncome: amount })
    .where(eq(budgetPeriod.id, period.id));
  return { month, expectedIncome: amount };
}
