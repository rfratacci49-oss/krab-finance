/**
 * Transactions récurrentes (EPIC 9, règles R6 et R3).
 *
 * Une règle produit des occurrences `planned` (sans effet sur le solde réel, les statistiques ni les
 * budgets) jusqu'à la fin du mois suivant. Valider une occurrence la passe en `cleared` ; l'ignorer la
 * supprime logiquement : elle reste dans l'index unique (règle, échéance) et n'est jamais régénérée.
 *
 * Pas de tâche planifiée : `syncRecurring` est appelée au début des lectures qui en dépendent. Elle
 * est idempotente (curseur `next_occurrence` + index unique) et sérialisée par utilisateur
 * (verrou consultatif transactionnel), toujours pris AVANT les verrous de comptes.
 */
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  schema,
  sql,
} from "@krab/db";
import {
  type RecurrenceRule,
  addDays,
  addMonths,
  describeRule,
  endOfMonth,
  formatRule,
  monthKeyOf,
  monthRange,
  nextOccurrence,
  occurrencesBetween,
  parseRule,
} from "@krab/domain";
import type { recurringConfirmAllInput, recurringConfirmInput } from "@krab/validation";
import { type recurringRuleCreateInput, recurringTemplateInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { uuidv7 } from "uuidv7";
import type { z } from "zod";
import {
  type Db,
  type Tx,
  assertOwned,
  audit,
  lockAccounts,
  notFound,
  recomputeBalance,
  sumCents,
} from "./common";
import { type CreateInput, buildSplits, rebalanceSplits, validateRefs } from "./ledger";

const { recurringRule, transaction, transactionSplit, account } = schema;

type DbWithTx = Db & { transaction: Tx["transaction"] };
type Template = z.output<typeof recurringTemplateInput>;
type RuleInput = z.output<typeof recurringRuleCreateInput>;
type RuleRow = typeof recurringRule.$inferSelect;
type TxRow = typeof transaction.$inferSelect;

/** Au-delà, `upcoming` / `forecast` ne génèrent plus d'occurrences. */
export const MAX_HORIZON_MONTHS = 12;

const abs = (v: bigint) => (v < 0n ? -v : v);
const maxDate = (a: string, b: string) => (a > b ? a : b);
const minDate = (a: string, b: string) => (a < b ? a : b);

// ── Horloge ─────────────────────────────────────────────────────────────────
const parisDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** Date du jour à Paris, « AAAA-MM-JJ ». */
export const todayInParis = (now = new Date()) => parisDate.format(now);
export const todayFor = (ctx: { today?: () => string }) => ctx.today?.() ?? todayInParis();

/** Fin du mois suivant `today`, repoussée jusqu'à `until` sans dépasser 12 mois. */
export function horizonFor(today: string, until?: string) {
  const month = monthKeyOf(today);
  const base = endOfMonth(`${addMonths(month, 1)}-01`);
  const cap = endOfMonth(`${addMonths(month, MAX_HORIZON_MONTHS)}-01`);
  return until ? minDate(maxDate(base, until), cap) : base;
}

// ── Modèle stocké (jsonb, montants en chaînes de centimes) ──────────────────
function toStored(t: Template) {
  return JSON.parse(JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

/** jsonb → modèle validé (montants `bigint`). `null` si la ligne est illisible (données antérieures). */
export function fromStored(json: unknown): Template | null {
  if (!json || typeof json !== "object") return null;
  const cents = (v: unknown) => (typeof v === "string" && /^\d{1,15}$/.test(v) ? BigInt(v) : v);
  const raw = json as Record<string, unknown>;
  const withBigints = {
    ...raw,
    amount: cents(raw.amount),
    ...(Array.isArray(raw.splits)
      ? {
          splits: raw.splits.map((s: Record<string, unknown>) => ({
            ...s,
            amount: cents(s.amount),
          })),
        }
      : {}),
  };
  const parsed = recurringTemplateInput.safeParse(withBigints);
  return parsed.success ? parsed.data : null;
}

function safeParseRule(text: string): RecurrenceRule | null {
  try {
    return parseRule(text);
  } catch {
    return null;
  }
}

/** Entrée de transaction équivalente au modèle d'opération, pour réutiliser les contrôles du grand livre. */
function operationInput(
  t: Extract<Template, { type: "expense" | "income" }>,
  date: string,
): CreateInput {
  return {
    type: t.type,
    accountId: t.accountId,
    amount: t.amount,
    date,
    label: t.label,
    payee: t.payee ?? null,
    categoryId: t.categoryId ?? null,
    projectId: t.projectId ?? null,
    projectCategoryId: t.projectCategoryId ?? null,
    splits: t.splits,
    paymentMethodId: t.paymentMethodId ?? null,
    refundOfId: null,
    status: "planned",
    isExceptional: false,
    note: t.note ?? null,
  };
}

async function validateTemplate(tx: Db, userId: string, t: Template, date: string) {
  if (t.type === "transfer") {
    await assertOwned(tx, userId, "account", [t.fromAccountId, t.toAccountId]);
    return;
  }
  const input = operationInput(t, date);
  const { splits } = buildSplits(input);
  await validateRefs(tx, userId, input, splits);
}

// ── Verrou et génération ────────────────────────────────────────────────────
/** Sérialise les opérations de récurrence d'un utilisateur jusqu'à la fin de la transaction SQL. */
async function lockUser(tx: Db, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`recurring:${userId}`}, 0))`,
  );
}

/** Insère une occurrence `planned` ; `false` si elle existe déjà (y compris ignorée). */
async function insertOccurrence(
  tx: Db,
  userId: string,
  rule: RuleRow,
  t: Template,
  date: string,
): Promise<boolean> {
  const common = {
    userId,
    date,
    label: t.label,
    note: t.note ?? null,
    status: "planned" as const,
    recurringRuleId: rule.id,
    occurrenceDate: date,
  };
  if (t.type === "transfer") {
    const transferId = uuidv7();
    const [out] = await tx
      .insert(transaction)
      .values({
        ...common,
        type: "transfer",
        accountId: t.fromAccountId,
        amount: -t.amount,
        transferId,
      })
      .onConflictDoNothing()
      .returning({ id: transaction.id });
    if (!out) return false;
    const [inLeg] = await tx
      .insert(transaction)
      .values({
        ...common,
        type: "transfer",
        accountId: t.toAccountId,
        amount: t.amount,
        transferId,
      })
      .returning({ id: transaction.id });
    await tx.insert(transactionSplit).values([
      { transactionId: out.id, amount: -t.amount },
      { transactionId: inLeg!.id, amount: t.amount },
    ]);
    return true;
  }
  const input = operationInput(t, date);
  const { amount, splits } = buildSplits(input);
  const [created] = await tx
    .insert(transaction)
    .values({
      ...common,
      type: t.type,
      accountId: t.accountId,
      amount,
      payee: input.payee ?? null,
      paymentMethodId: input.paymentMethodId ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: transaction.id });
  if (!created) return false;
  await tx
    .insert(transactionSplit)
    .values(splits.map((s) => ({ ...s, transactionId: created.id })));
  return true;
}

/** Prochaine échéance à générer à partir de `onOrAfter`, `null` après la date de fin. */
function cursorFrom(
  rule: RecurrenceRule,
  startDate: string,
  endDate: string | null,
  onOrAfter: string,
) {
  const next = nextOccurrence(rule, startDate, maxDate(onOrAfter, startDate));
  return endDate && next > endDate ? null : next;
}

const dueRules = (userId: string, horizon: string) =>
  and(
    eq(recurringRule.userId, userId),
    eq(recurringRule.active, true),
    isNull(recurringRule.deletedAt),
    isNotNull(recurringRule.nextOccurrence),
    lte(recurringRule.nextOccurrence, horizon),
  );

const dueAutoPost = (userId: string, today: string) =>
  and(
    eq(transaction.userId, userId),
    eq(recurringRule.userId, userId),
    eq(transaction.status, "planned"),
    isNull(transaction.deletedAt),
    lte(transaction.date, today),
    eq(recurringRule.autoPost, true),
    eq(recurringRule.active, true),
    isNull(recurringRule.deletedAt),
  );

/** Génération + validation automatique. Suppose le verrou utilisateur pris. */
async function syncInTx(tx: Tx, userId: string, today: string, horizon: string) {
  let created = 0;
  const rules = await tx
    .select()
    .from(recurringRule)
    .where(dueRules(userId, horizon))
    .orderBy(asc(recurringRule.id))
    .for("update");
  for (const rule of rules) {
    const parsed = safeParseRule(rule.rrule);
    const tpl = fromStored(rule.template);
    if (!parsed || !tpl) {
      // Ligne illisible (antérieure à la phase 6) : on arrête de la considérer.
      await tx
        .update(recurringRule)
        .set({ nextOccurrence: null })
        .where(eq(recurringRule.id, rule.id));
      continue;
    }
    const limit = rule.endDate ? minDate(rule.endDate, horizon) : horizon;
    for (const date of occurrencesBetween(parsed, rule.startDate, rule.nextOccurrence!, limit)) {
      if (await insertOccurrence(tx, userId, rule, tpl, date)) created++;
    }
    await tx
      .update(recurringRule)
      .set({ nextOccurrence: cursorFrom(parsed, rule.startDate, rule.endDate, addDays(limit, 1)) })
      .where(eq(recurringRule.id, rule.id));
  }

  // Validation automatique des échéances arrivées (les deux jambes d'un transfert portent la règle).
  const due = await tx
    .select({
      id: transaction.id,
      accountId: transaction.accountId,
      amount: transaction.amount,
      type: transaction.type,
    })
    .from(transaction)
    .innerJoin(recurringRule, eq(recurringRule.id, transaction.recurringRuleId))
    .where(dueAutoPost(userId, today));
  if (due.length) {
    const accounts = [...new Set(due.map((d) => d.accountId))];
    await lockAccounts(tx, accounts);
    await tx
      .update(transaction)
      .set({ status: "cleared" })
      .where(
        and(
          inArray(
            transaction.id,
            due.map((d) => d.id),
          ),
          eq(transaction.status, "planned"),
          isNull(transaction.deletedAt),
        ),
      );
    for (const a of accounts) await recomputeBalance(tx, a);
  }
  const posted = due.filter((d) => d.type !== "transfer" || d.amount < 0n).length;
  return { created, posted };
}

/**
 * Génère les occurrences jusqu'à l'horizon (fin du mois suivant, ou `until`) et valide celles des
 * règles `autoPost` arrivées à échéance. Idempotente ; ne prend ni transaction ni verrou s'il n'y a
 * rien à faire (deux lectures indexées).
 */
export async function syncRecurring(
  db: DbWithTx,
  userId: string,
  today: string,
  { until }: { until?: string } = {},
) {
  const horizon = horizonFor(today, until);
  const [rule] = await db
    .select({ id: recurringRule.id })
    .from(recurringRule)
    .where(dueRules(userId, horizon))
    .limit(1);
  const [auto] = rule
    ? [undefined]
    : await db
        .select({ id: transaction.id })
        .from(transaction)
        .innerJoin(recurringRule, eq(recurringRule.id, transaction.recurringRuleId))
        .where(dueAutoPost(userId, today))
        .limit(1);
  if (!rule && !auto) return { created: 0, posted: 0 };
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    return syncInTx(tx, userId, today, horizon);
  });
}

// ── Règles ──────────────────────────────────────────────────────────────────
function toView(row: RuleRow, today: string) {
  const rule = safeParseRule(row.rrule);
  const template = fromStored(row.template);
  const nextDate = row.active && rule ? cursorFrom(rule, row.startDate, row.endDate, today) : null;
  return {
    id: row.id,
    rrule: row.rrule,
    rule,
    description: rule ? describeRule(rule, row.startDate) : "Règle illisible",
    template,
    startDate: row.startDate,
    endDate: row.endDate,
    autoPost: row.autoPost,
    active: row.active,
    /** Prochaine échéance à partir d'aujourd'hui (null si en pause ou terminée). */
    nextDate,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export type RecurringRuleView = ReturnType<typeof toView>;

async function loadRule(tx: Db, userId: string, id: string, { lock = false } = {}) {
  const q = tx
    .select()
    .from(recurringRule)
    .where(
      and(
        eq(recurringRule.id, id),
        eq(recurringRule.userId, userId),
        isNull(recurringRule.deletedAt),
      ),
    );
  const [row] = lock ? await q.for("update") : await q;
  if (!row) throw notFound("Récurrence");
  return row;
}

/**
 * Supprime physiquement les occurrences à venir (échéance ≥ aujourd'hui) encore `planned` et jamais
 * modifiées : elles n'ont jamais compté nulle part et seront régénérées. Les occurrences validées,
 * modifiées à la main (updatedAt ≠ createdAt) ou ignorées (supprimées logiquement) sont conservées.
 */
async function dropFuturePlanned(tx: Db, userId: string, ruleId: string, today: string) {
  const removed = await tx
    .delete(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.recurringRuleId, ruleId),
        eq(transaction.status, "planned"),
        isNull(transaction.deletedAt),
        gte(transaction.occurrenceDate, today),
        sql`${transaction.updatedAt} = ${transaction.createdAt}`,
      ),
    )
    .returning({ id: transaction.id });
  return removed.length;
}

export async function listRules(db: DbWithTx, userId: string, today: string) {
  await syncRecurring(db, userId, today);
  const rows = await db
    .select()
    .from(recurringRule)
    .where(and(eq(recurringRule.userId, userId), isNull(recurringRule.deletedAt)))
    .orderBy(asc(recurringRule.createdAt));
  return rows.map((r) => toView(r, today));
}

export async function createRule(db: DbWithTx, userId: string, input: RuleInput, today: string) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    await validateTemplate(tx, userId, input.template, input.startDate);
    // Pas de génération rétroactive : les échéances passées ont en général déjà été saisies.
    const next = cursorFrom(input.rule, input.startDate, input.endDate ?? null, today);
    const [row] = await tx
      .insert(recurringRule)
      .values({
        userId,
        template: toStored(input.template),
        rrule: formatRule(input.rule),
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        nextOccurrence: next,
        autoPost: input.autoPost,
        active: true,
      })
      .returning();
    await audit(tx, userId, "recurring_rule", row!.id, "create", { rrule: row!.rrule });
    await syncInTx(tx, userId, today, horizonFor(today));
    return toView(row!, today);
  });
}

export async function updateRule(
  db: DbWithTx,
  userId: string,
  id: string,
  input: RuleInput,
  today: string,
) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const old = await loadRule(tx, userId, id, { lock: true });
    await validateTemplate(tx, userId, input.template, input.startDate);
    const removed = await dropFuturePlanned(tx, userId, id, today);
    const [row] = await tx
      .update(recurringRule)
      .set({
        template: toStored(input.template),
        rrule: formatRule(input.rule),
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        autoPost: input.autoPost,
        nextOccurrence: old.active
          ? cursorFrom(input.rule, input.startDate, input.endDate ?? null, today)
          : old.nextOccurrence,
      })
      .where(and(eq(recurringRule.id, id), eq(recurringRule.userId, userId)))
      .returning();
    await audit(tx, userId, "recurring_rule", id, "update", { removedPlanned: removed });
    await syncInTx(tx, userId, today, horizonFor(today));
    return toView(row!, today);
  });
}

/** Pause : plus de génération ; les échéances futures non modifiées disparaissent du prévisionnel. */
export async function setRuleActive(
  db: DbWithTx,
  userId: string,
  id: string,
  active: boolean,
  today: string,
) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const old = await loadRule(tx, userId, id, { lock: true });
    if (old.active === active) return toView(old, today);
    const parsed = safeParseRule(old.rrule);
    if (!parsed)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Règle de récurrence illisible" });
    if (!active) await dropFuturePlanned(tx, userId, id, today);
    const [row] = await tx
      .update(recurringRule)
      .set({
        active,
        // Reprise : on repart d'aujourd'hui, les échéances de la pause ne sont pas rattrapées.
        ...(active
          ? { nextOccurrence: cursorFrom(parsed, old.startDate, old.endDate, today) }
          : {}),
      })
      .where(eq(recurringRule.id, id))
      .returning();
    await audit(tx, userId, "recurring_rule", id, active ? "resume" : "pause");
    if (active) await syncInTx(tx, userId, today, horizonFor(today));
    return toView(row!, today);
  });
}

/** Suppression logique de la règle et de ses échéances non validées ; les validées restent. */
export async function deleteRule(db: DbWithTx, userId: string, id: string) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    await loadRule(tx, userId, id, { lock: true });
    const now = new Date();
    await tx
      .update(recurringRule)
      .set({ deletedAt: now, active: false, nextOccurrence: null })
      .where(eq(recurringRule.id, id));
    const removed = await tx
      .update(transaction)
      .set({ deletedAt: now })
      .where(
        and(
          eq(transaction.userId, userId),
          eq(transaction.recurringRuleId, id),
          eq(transaction.status, "planned"),
          isNull(transaction.deletedAt),
        ),
      )
      .returning({ id: transaction.id });
    await audit(tx, userId, "recurring_rule", id, "delete", { removedPlanned: removed.length });
    return { removedPlanned: removed.length };
  });
}

// ── Échéances ───────────────────────────────────────────────────────────────
/** Échéances du mois (à venir et déjà validées) ; un transfert n'apparaît qu'une fois. */
export async function upcoming(db: DbWithTx, userId: string, month: string, today: string) {
  const { start, endExclusive } = monthRange(month);
  await syncRecurring(db, userId, today, { until: addDays(endExclusive, -1) });
  const rows = await db
    .select({
      tx: transaction,
      accountName: account.name,
      rrule: recurringRule.rrule,
      ruleStart: recurringRule.startDate,
    })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .innerJoin(recurringRule, eq(recurringRule.id, transaction.recurringRuleId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(recurringRule.userId, userId),
        isNull(transaction.deletedAt),
        gte(transaction.date, start),
        lt(transaction.date, endExclusive),
        or(ne(transaction.type, "transfer"), lt(transaction.amount, 0n)),
      ),
    )
    .orderBy(asc(transaction.date), asc(transaction.label));
  const transferIds = rows.map((r) => r.tx.transferId).filter((x): x is string => !!x);
  const otherLegs = transferIds.length
    ? await db
        .select({
          transferId: transaction.transferId,
          accountId: transaction.accountId,
          accountName: account.name,
        })
        .from(transaction)
        .innerJoin(account, eq(account.id, transaction.accountId))
        .where(
          and(
            eq(transaction.userId, userId),
            inArray(transaction.transferId, transferIds),
            sql`${transaction.amount} > 0`,
          ),
        )
    : [];
  const ids = rows.map((r) => r.tx.id);
  const firstSplits = ids.length
    ? await db
        .select({
          transactionId: transactionSplit.transactionId,
          categoryId: transactionSplit.categoryId,
        })
        .from(transactionSplit)
        .where(inArray(transactionSplit.transactionId, ids))
        .orderBy(asc(transactionSplit.id))
    : [];
  const splitsByTx = Map.groupBy(firstSplits, (s) => s.transactionId);
  const items = rows.map(({ tx: t, accountName, rrule, ruleStart }) => {
    const other = t.transferId ? otherLegs.find((o) => o.transferId === t.transferId) : undefined;
    const parsed = safeParseRule(rrule);
    const splits = splitsByTx.get(t.id) ?? [];
    return {
      transactionId: t.id,
      ruleId: t.recurringRuleId!,
      ruleDescription: parsed ? describeRule(parsed, ruleStart) : "",
      date: t.date,
      occurrenceDate: t.occurrenceDate,
      status: t.status,
      /** Échéance passée non validée. */
      overdue: t.status === "planned" && t.date < today,
      type: t.type,
      /** Signé (négatif = sortie) ; pour un transfert, la jambe sortante. */
      amount: t.amount,
      label: t.label,
      accountId: t.accountId,
      accountName,
      counterpartAccountId: other?.accountId ?? null,
      counterpartAccountName: other?.accountName ?? null,
      categoryId: splits[0]?.categoryId ?? null,
      splitCount: splits.length,
    };
  });
  const planned = items.filter((i) => i.status === "planned");
  const sumOf = (xs: typeof items) => xs.reduce((a, i) => a + abs(i.amount), 0n);
  return {
    month,
    items,
    totals: {
      plannedCount: planned.length,
      confirmedCount: items.length - planned.length,
      plannedIncome: sumOf(planned.filter((i) => i.type === "income")),
      plannedExpense: sumOf(planned.filter((i) => i.type === "expense")),
      plannedTransfers: sumOf(planned.filter((i) => i.type === "transfer")),
    },
  };
}

/** Occurrence `planned` de l'utilisateur et ses jambes (2 pour un transfert), verrouillées. */
async function loadPlanned(tx: Tx, userId: string, transactionId: string) {
  const [first] = await tx
    .select()
    .from(transaction)
    .where(
      and(
        eq(transaction.id, transactionId),
        eq(transaction.userId, userId),
        isNull(transaction.deletedAt),
      ),
    );
  if (!first) throw notFound("Échéance");
  const where = first.transferId
    ? and(eq(transaction.transferId, first.transferId), eq(transaction.userId, userId))
    : eq(transaction.id, first.id);
  const legsBefore = await tx
    .select({ accountId: transaction.accountId })
    .from(transaction)
    .where(where);
  await lockAccounts(
    tx,
    legsBefore.map((l) => l.accountId),
  );
  const legs: TxRow[] = await tx
    .select()
    .from(transaction)
    .where(and(where, isNull(transaction.deletedAt)))
    .orderBy(asc(transaction.amount))
    .for("update");
  const main = legs.find((l) => l.id === transactionId);
  if (!main) throw notFound("Échéance");
  if (main.status !== "planned")
    throw new TRPCError({ code: "BAD_REQUEST", message: "Cette échéance est déjà validée" });
  return { main, legs };
}

/** planned → cleared ; montant et date ajustables (R3 : ventilations rééquilibrées au prorata). */
async function confirmInTx(tx: Tx, userId: string, input: z.output<typeof recurringConfirmInput>) {
  const { main, legs } = await loadPlanned(tx, userId, input.transactionId);
  const date = input.date ?? main.date;
  const amount = input.amount ?? abs(main.amount);
  if (main.type === "transfer") {
    for (const leg of legs) {
      const signed = leg.amount < 0n ? -amount : amount;
      if (signed !== leg.amount) {
        await tx.delete(transactionSplit).where(eq(transactionSplit.transactionId, leg.id));
        await tx.insert(transactionSplit).values({ transactionId: leg.id, amount: signed });
      }
      await tx
        .update(transaction)
        .set({ amount: signed, date, status: "cleared" })
        .where(eq(transaction.id, leg.id));
    }
  } else {
    const sign = main.amount < 0n ? -1n : 1n;
    if (amount !== abs(main.amount)) {
      const existing = await tx
        .select()
        .from(transactionSplit)
        .where(eq(transactionSplit.transactionId, main.id))
        .orderBy(asc(transactionSplit.id));
      const splits = rebalanceSplits(amount, existing);
      await tx.delete(transactionSplit).where(eq(transactionSplit.transactionId, main.id));
      await tx
        .insert(transactionSplit)
        .values(splits.map((s) => ({ ...s, amount: s.amount * sign, transactionId: main.id })));
    }
    await tx
      .update(transaction)
      .set({ amount: amount * sign, date, status: "cleared" })
      .where(eq(transaction.id, main.id));
  }
  for (const a of new Set(legs.map((l) => l.accountId))) await recomputeBalance(tx, a);
  await audit(tx, userId, "transaction", main.id, "confirm", {
    planned: abs(main.amount),
    actual: amount,
    ...(date !== main.date ? { date } : {}),
  });
  return {
    id: main.id,
    amount: main.amount < 0n ? -amount : amount,
    date,
    status: "cleared" as const,
  };
}

export async function confirmOccurrence(
  db: DbWithTx,
  userId: string,
  input: z.output<typeof recurringConfirmInput>,
) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    return confirmInTx(tx, userId, input);
  });
}

/** Ignore une échéance : suppression logique, jamais régénérée. */
export async function skipOccurrence(db: DbWithTx, userId: string, transactionId: string) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const { main, legs } = await loadPlanned(tx, userId, transactionId);
    if (!main.recurringRuleId)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Cette opération n'est pas une échéance récurrente",
      });
    await tx
      .update(transaction)
      .set({ deletedAt: new Date() })
      .where(
        inArray(
          transaction.id,
          legs.map((l) => l.id),
        ),
      );
    // Sans effet sur le solde (planned) ; recalcul par sécurité, sous verrou.
    for (const a of new Set(legs.map((l) => l.accountId))) await recomputeBalance(tx, a);
    await audit(tx, userId, "transaction", main.id, "skip");
    return { id: main.id, skipped: true as const };
  });
}

/** Valide d'un coup les échéances du mois jusqu'à `upToDate` (défaut : aujourd'hui), au montant prévu. */
export async function confirmAll(
  db: DbWithTx,
  userId: string,
  input: z.output<typeof recurringConfirmAllInput>,
  today: string,
) {
  const { start, endExclusive } = monthRange(input.month);
  const upTo = minDate(input.upToDate ?? today, addDays(endExclusive, -1));
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const rows = await tx
      .select({ id: transaction.id })
      .from(transaction)
      .where(
        and(
          eq(transaction.userId, userId),
          isNotNull(transaction.recurringRuleId),
          eq(transaction.status, "planned"),
          isNull(transaction.deletedAt),
          gte(transaction.date, start),
          lte(transaction.date, upTo),
          or(ne(transaction.type, "transfer"), lt(transaction.amount, 0n)),
        ),
      )
      .orderBy(asc(transaction.date));
    for (const r of rows) await confirmInTx(tx, userId, { transactionId: r.id });
    return { count: rows.length };
  });
}

/**
 * Solde prévisionnel (R6) : solde réel + Σ opérations `planned` datées jusqu'à la fin du mois
 * (y compris les échéances passées non encore validées).
 */
export async function forecast(db: DbWithTx, userId: string, month: string, today: string) {
  const { endExclusive } = monthRange(month);
  await syncRecurring(db, userId, today, { until: addDays(endExclusive, -1) });
  const accounts = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), isNull(account.deletedAt), isNull(account.archivedAt)))
    .orderBy(asc(account.sortOrder), asc(account.createdAt));
  const planned = await db
    .select({ accountId: transaction.accountId, total: sumCents(transaction.amount) })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.status, "planned"),
        isNull(transaction.deletedAt),
        lt(transaction.date, endExclusive),
      ),
    )
    .groupBy(transaction.accountId);
  const byAccount = new Map(planned.map((p) => [p.accountId, p.total]));
  const items = accounts.map((a) => {
    const plannedTotal = byAccount.get(a.id) ?? 0n;
    return {
      accountId: a.id,
      name: a.name,
      type: a.type,
      includeInNetWorth: a.includeInNetWorth,
      currentBalance: a.currentBalance,
      plannedTotal,
      forecastBalance: a.currentBalance + plannedTotal,
    };
  });
  const nw = items.filter((i) => i.includeInNetWorth);
  return {
    month,
    accounts: items,
    total: {
      currentBalance: nw.reduce((s, i) => s + i.currentBalance, 0n),
      plannedTotal: nw.reduce((s, i) => s + i.plannedTotal, 0n),
      forecastBalance: nw.reduce((s, i) => s + i.forecastBalance, 0n),
    },
  };
}
