/**
 * Objectifs d'épargne (règles G1 à G8). Progression calculée à la lecture par
 * `computeGoals` (@krab/domain) : jamais stockée, jamais comptée deux fois.
 * Lecture seule sur les écritures : aucun objectif ne crée ni ne modifie de transaction.
 */
import { and, asc, eq, gte, inArray, isNull, lt, ne, schema, sql } from "@krab/db";
import {
  type AccountFunding,
  type GoalFigures,
  SAVINGS_WINDOW_MONTHS,
  addMonths,
  computeGoals,
  monthKeyOf,
  monthRange,
  nextMonth,
} from "@krab/domain";
import type { goalCreateInput, goalSuggestRecurringInput, goalUpdateInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { type Db, type Tx, assertOwned, notFound, sumCents } from "./common";
import { forecast, todayInParis } from "./recurring";

const { savingsGoal, account, project, transaction } = schema;
type GoalRow = typeof savingsGoal.$inferSelect;
type DbWithTx = Db & { transaction: Tx["transaction"] };

const badRequest = (message: string) => new TRPCError({ code: "BAD_REQUEST", message });

const alive = (userId: string) =>
  and(eq(savingsGoal.userId, userId), isNull(savingsGoal.deletedAt));

const stateOf = (g: GoalRow): GoalFigures["state"] =>
  g.archivedAt ? "archived" : g.completedAt ? "completed" : "active";

/** Transferts nets réels reçus par compte sur les `SAVINGS_WINDOW_MONTHS` derniers mois complets. */
async function savedOverWindow(db: Db, userId: string, accountIds: string[], today: string) {
  if (!accountIds.length) return new Map<string, bigint>();
  const current = monthKeyOf(today);
  const start = monthRange(addMonths(current, -SAVINGS_WINDOW_MONTHS)).start;
  const end = monthRange(current).start;
  const rows = await db
    .select({ accountId: transaction.accountId, total: sumCents(transaction.amount) })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transaction.accountId, accountIds),
        eq(transaction.type, "transfer"),
        isNull(transaction.deletedAt),
        ne(transaction.status, "planned"),
        gte(transaction.date, start),
        lt(transaction.date, end),
      ),
    )
    .groupBy(transaction.accountId);
  return new Map(rows.map((r) => [r.accountId, r.total]));
}

/** Objectifs de l'utilisateur avec leur progression, et synthèse par compte lié. */
export async function listGoals(
  db: Db,
  userId: string,
  today: string,
  { includeArchived = false }: { includeArchived?: boolean } = {},
) {
  const rows = await db
    .select()
    .from(savingsGoal)
    .where(and(alive(userId), includeArchived ? undefined : isNull(savingsGoal.archivedAt)))
    .orderBy(asc(savingsGoal.priority), asc(savingsGoal.createdAt));

  const accountIds = [...new Set(rows.map((r) => r.accountId).filter((x): x is string => !!x))];
  const projectIds = [...new Set(rows.map((r) => r.projectId).filter((x): x is string => !!x))];
  const accounts = accountIds.length
    ? await db
        .select({
          id: account.id,
          name: account.name,
          balance: account.currentBalance,
          archivedAt: account.archivedAt,
          deletedAt: account.deletedAt,
        })
        .from(account)
        .where(and(eq(account.userId, userId), inArray(account.id, accountIds)))
    : [];
  const projects = projectIds.length
    ? await db
        .select({ id: project.id, name: project.name })
        .from(project)
        .where(
          and(
            eq(project.userId, userId),
            inArray(project.id, projectIds),
            isNull(project.deletedAt),
          ),
        )
    : [];
  const usable = accounts.filter((a) => !a.archivedAt && !a.deletedAt);
  const saved = await savedOverWindow(
    db,
    userId,
    usable.map((a) => a.id),
    today,
  );
  // Prévision fin du mois courant (R6) : seulement si un objectif actif a un compte utilisable.
  const needsForecast = rows.some(
    (r) => stateOf(r) === "active" && usable.some((a) => a.id === r.accountId),
  );
  const forecastByAccount = needsForecast
    ? new Map(
        (await forecast(db, userId, monthKeyOf(today), today)).accounts.map((a) => [
          a.accountId,
          a.forecastBalance,
        ]),
      )
    : new Map<string, bigint>();

  const funding = new Map<string, AccountFunding>();
  for (const a of accounts) {
    const ok = !a.archivedAt && !a.deletedAt;
    funding.set(a.id, {
      balance: ok ? a.balance : null,
      forecastBalance: ok ? (forecastByAccount.get(a.id) ?? null) : null,
      savedOverWindow: saved.get(a.id) ?? 0n,
    });
  }
  const progress = computeGoals(
    rows.map((r) => ({
      id: r.id,
      targetAmount: r.targetAmount,
      targetDate: r.targetDate,
      startDate: todayInParis(r.createdAt),
      accountId: r.accountId,
      manualAmount: r.manualAmount,
      priority: r.priority,
      state: stateOf(r),
    })),
    funding,
    today,
  );

  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const goals = rows.map((r) => ({
    ...r,
    accountName: r.accountId ? (accountName.get(r.accountId) ?? null) : null,
    projectName: r.projectId ? (projectName.get(r.projectId) ?? null) : null,
    state: stateOf(r),
    ...progress.get(r.id)!,
  }));
  const accountSummaries = usable
    .filter((a) => goals.some((g) => g.state === "active" && g.accountId === a.id))
    .map((a) => {
      const linked = goals.filter((g) => g.state === "active" && g.accountId === a.id);
      const allocated = linked.reduce((s, g) => s + g.saved, 0n);
      // G5 : les efforts mensuels des objectifs d'un même compte s'additionnent.
      const monthlyEffort = linked.reduce((s, g) => s + (g.monthlyEffort ?? 0n), 0n);
      const pool = a.balance > 0n ? a.balance : 0n;
      return {
        accountId: a.id,
        name: a.name,
        balance: a.balance,
        allocated,
        unallocated: pool - allocated,
        monthlyEffort,
      };
    });
  return { goals, accounts: accountSummaries };
}

export type GoalView = Awaited<ReturnType<typeof listGoals>>["goals"][number];

export async function getGoal(db: Db, userId: string, id: string, today: string) {
  const { goals } = await listGoals(db, userId, today, { includeArchived: true });
  const goal = goals.find((g) => g.id === id);
  if (!goal) throw notFound("Objectif");
  return goal;
}

function assertFutureDate(targetDate: string | null | undefined, today: string) {
  if (targetDate && targetDate < today) throw badRequest("La date cible est déjà passée");
}

/** Un objectif est en euros (devise par défaut) : on refuse un compte lié dans une autre devise. */
async function assertSameCurrency(
  db: Db,
  accountId: string | null | undefined,
  goalCurrency = "EUR",
) {
  if (!accountId) return;
  const [acc] = await db
    .select({ currency: schema.account.currency })
    .from(schema.account)
    .where(eq(schema.account.id, accountId));
  if (acc && acc.currency !== goalCurrency) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Le compte lié doit être dans la même devise que l'objectif",
    });
  }
}

export async function createGoal(
  db: DbWithTx,
  userId: string,
  input: z.output<typeof goalCreateInput>,
  today: string,
) {
  assertFutureDate(input.targetDate, today);
  await assertOwned(db, userId, "account", [input.accountId]);
  await assertOwned(db, userId, "project", [input.projectId]);
  await assertSameCurrency(db, input.accountId);
  const id = await db.transaction(async (tx) => {
    const [last] = await tx
      .select({ max: sql<number | null>`max(${savingsGoal.priority})` })
      .from(savingsGoal)
      .where(alive(userId));
    const [created] = await tx
      .insert(savingsGoal)
      .values({
        userId,
        name: input.name,
        targetAmount: input.targetAmount,
        targetDate: input.targetDate ?? null,
        accountId: input.accountId ?? null,
        manualAmount: input.accountId ? null : (input.manualAmount ?? null),
        projectId: input.projectId ?? null,
        priority: last?.max == null ? 0 : Number(last.max) + 1,
        color: input.color ?? null,
        icon: input.icon ?? null,
      })
      .returning({ id: savingsGoal.id });
    return created!.id;
  });
  return getGoal(db, userId, id, today);
}

async function currentGoal(db: Db, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(savingsGoal)
    .where(and(eq(savingsGoal.id, id), alive(userId)));
  if (!row) throw notFound("Objectif");
  return row;
}

export async function updateGoal(
  db: Db,
  userId: string,
  input: z.output<typeof goalUpdateInput>,
  today: string,
) {
  const { id, ...values } = input;
  const current = await currentGoal(db, userId, id);
  if (values.targetDate !== undefined && values.targetDate !== current.targetDate) {
    assertFutureDate(values.targetDate, today);
  }
  // Une référence inchangée reste acceptée même archivée (on peut renommer l'objectif d'un
  // livret archivé) ; une nouvelle référence doit être active et appartenir à l'utilisateur.
  if (values.accountId !== undefined && values.accountId !== current.accountId) {
    await assertOwned(db, userId, "account", [values.accountId]);
    await assertSameCurrency(db, values.accountId, current.currency);
  }
  if (values.projectId !== undefined && values.projectId !== current.projectId) {
    await assertOwned(db, userId, "project", [values.projectId]);
  }
  const accountId = values.accountId === undefined ? current.accountId : values.accountId;
  // G2 : une seule source. Choisir un compte efface le montant saisi.
  const manualAmount = values.accountId
    ? null
    : values.manualAmount === undefined
      ? current.manualAmount
      : values.manualAmount;
  if (accountId && manualAmount != null) {
    throw badRequest("Choisis un compte lié OU un montant déjà mis de côté, pas les deux");
  }
  const [updated] = await db
    .update(savingsGoal)
    .set({ ...values, accountId, manualAmount })
    .where(and(eq(savingsGoal.id, id), alive(userId)))
    .returning({ id: savingsGoal.id });
  if (!updated) throw notFound("Objectif");
  return getGoal(db, userId, id, today);
}

/**
 * G4 : nouvel ordre de remplissage. `ids` (du premier servi au dernier) passent devant ; les autres
 * objectifs suivent dans leur ordre actuel. Priorités réécrites de 0 à n − 1 sous verrou.
 */
export async function reorderGoals(db: DbWithTx, userId: string, ids: string[], today: string) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: savingsGoal.id, priority: savingsGoal.priority })
      .from(savingsGoal)
      .where(alive(userId))
      .orderBy(asc(savingsGoal.priority), asc(savingsGoal.createdAt), asc(savingsGoal.id))
      .for("update");
    const known = new Set(rows.map((r) => r.id));
    if (ids.some((id) => !known.has(id))) throw notFound("Objectif");
    const first = new Set(ids);
    const order = [...ids, ...rows.map((r) => r.id).filter((id) => !first.has(id))];
    const before = new Map(rows.map((r) => [r.id, r.priority]));
    for (const [priority, id] of order.entries()) {
      if (before.get(id) === priority) continue;
      await tx
        .update(savingsGoal)
        .set({ priority })
        .where(and(eq(savingsGoal.id, id), eq(savingsGoal.userId, userId)));
    }
  });
  return listGoals(db, userId, today, { includeArchived: true });
}

async function setFlag(
  db: Db,
  userId: string,
  id: string,
  values: Partial<Pick<GoalRow, "archivedAt" | "completedAt">>,
  today: string,
) {
  const [row] = await db
    .update(savingsGoal)
    .set(values)
    .where(and(eq(savingsGoal.id, id), alive(userId)))
    .returning({ id: savingsGoal.id });
  if (!row) throw notFound("Objectif");
  return getGoal(db, userId, id, today);
}

export const archiveGoal = (db: Db, userId: string, id: string, archived: boolean, today: string) =>
  setFlag(db, userId, id, { archivedAt: archived ? new Date() : null }, today);

export const completeGoal = (
  db: Db,
  userId: string,
  id: string,
  completed: boolean,
  today: string,
) => setFlag(db, userId, id, { completedAt: completed ? new Date() : null }, today);

/** Suppression logique : l'objectif disparaît, aucune écriture n'est touchée. */
export async function deleteGoal(db: Db, userId: string, id: string) {
  const [row] = await db
    .update(savingsGoal)
    .set({ deletedAt: new Date() })
    .where(and(eq(savingsGoal.id, id), alive(userId)))
    .returning({ id: savingsGoal.id });
  if (!row) throw notFound("Objectif");
  return { id: row.id, deleted: true as const };
}

/**
 * G8 : modèle de virement mensuel (compte courant → compte de l'objectif, montant = effort mensuel)
 * à passer tel quel à `recurring.create`. Ne crée rien. Versements le 1er de chaque mois, du mois
 * suivant jusqu'à la date cible : leur nombre est celui des « mois restants » de l'effort mensuel.
 */
export async function suggestRecurring(
  db: Db,
  userId: string,
  input: z.output<typeof goalSuggestRecurringInput>,
  today: string,
) {
  const goal = await getGoal(db, userId, input.id, today);
  if (goal.state !== "active") throw badRequest("Cet objectif est terminé ou archivé");
  if (!goal.accountId || goal.accountUnavailable) {
    throw badRequest("Associe un compte d'épargne actif à l'objectif");
  }
  if (!goal.targetDate || goal.monthlyEffort == null) {
    throw badRequest("Fixe une date cible pour calculer l'effort mensuel");
  }
  if (goal.monthlyEffort === 0n) throw badRequest("Cet objectif est déjà atteint");
  const current = monthKeyOf(today);
  if (monthKeyOf(goal.targetDate) <= current) {
    throw badRequest("L'échéance tombe ce mois-ci : fais plutôt un virement ponctuel");
  }

  let fromAccountId = input.fromAccountId;
  if (fromAccountId) {
    await assertOwned(db, userId, "account", [fromAccountId]);
  } else {
    const [candidate] = await db
      .select({ id: account.id })
      .from(account)
      .where(
        and(
          eq(account.userId, userId),
          isNull(account.deletedAt),
          isNull(account.archivedAt),
          ne(account.id, goal.accountId),
          sql`(${account.isDefault} OR ${account.type} = 'checking')`,
        ),
      )
      .orderBy(sql`${account.isDefault} desc`, asc(account.sortOrder), asc(account.createdAt))
      .limit(1);
    if (!candidate) throw badRequest("Choisis le compte à débiter");
    fromAccountId = candidate.id;
  }
  if (fromAccountId === goal.accountId) throw badRequest("Choisis deux comptes différents");

  return {
    rule: { freq: "MONTHLY" as const, interval: 1, byMonthDay: 1 },
    startDate: `${nextMonth(current)}-01`,
    endDate: goal.targetDate,
    autoPost: false,
    template: {
      type: "transfer" as const,
      fromAccountId,
      toAccountId: goal.accountId,
      amount: goal.monthlyEffort,
      label: `Épargne : ${goal.name}`.slice(0, 140),
    },
  };
}
