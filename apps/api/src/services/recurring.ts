/**
 * Transactions récurrentes (EPIC 9, règles R6 et R3).
 *
 * Une règle produit des occurrences `planned` (sans effet sur le solde réel, les statistiques ni les
 * budgets) jusqu'à la fin du mois suivant. Valider une occurrence la passe en `cleared` ; l'ignorer la
 * supprime logiquement : elle reste dans l'index unique (règle, échéance) et n'est jamais régénérée.
 *
 * Pas de tâche planifiée et aucune écriture dans les lectures : la génération (`syncRecurring`) est
 * déclenchée par la mutation `recurring.sync` (appelée par les clients à l'ouverture et au retour au
 * premier plan) et par les mutations de règles. Elle est idempotente (curseur `next_occurrence` +
 * index unique) et sérialisée par utilisateur (verrou consultatif transactionnel).
 *
 * Ordre des verrous (anti-interblocage, identique au grand livre) : verrou consultatif utilisateur →
 * règles (FOR UPDATE) → TOUS les comptes concernés, une seule fois, triés par id → lignes de
 * transactions. Aucune insertion n'a lieu avant le verrouillage des comptes : le verrou de clé
 * étrangère (FOR KEY SHARE) posé par un INSERT ne porte donc que sur un compte déjà verrouillé.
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
import {
  CONFLICT_MESSAGE,
  type CreateInput,
  buildSplits,
  rebalanceSplits,
  validateRefs,
} from "./ledger";

const {
  recurringRule,
  transaction,
  transactionSplit,
  account,
  category,
  paymentMethod,
  project,
  projectCategory,
} = schema;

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

// ── Références du modèle (comptes, catégories, moyens de paiement, projets) ─────
/** Raison pour laquelle une règle ne peut plus générer ; exposée dans `recurring.list` (`pausedReason`). */
export type PausedReason =
  | "invalid_rule"
  | "account_unavailable"
  | "category_unavailable"
  | "payment_method_unavailable"
  | "project_unavailable";

const PAUSED_MESSAGES: Record<PausedReason, string> = {
  invalid_rule: "Règle de récurrence illisible",
  account_unavailable: "Un compte de cette récurrence est archivé ou supprimé",
  category_unavailable: "Une catégorie de cette récurrence est archivée ou supprimée",
  payment_method_unavailable:
    "Le moyen de paiement de cette récurrence est archivé, supprimé ou rattaché à un autre compte",
  project_unavailable: "Un projet de cette récurrence est supprimé",
};

/** Références utilisables (ni archivées ni supprimées) de l'utilisateur. */
interface RefState {
  accounts: Set<string>;
  categories: Set<string>;
  /** Moyen de paiement → compte de rattachement. */
  paymentMethods: Map<string, string>;
  projects: Set<string>;
  /** Dépense prévue → projet. */
  projectCategories: Map<string, string>;
}

async function loadRefState(db: Db, userId: string): Promise<RefState> {
  const accounts = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), isNull(account.deletedAt), isNull(account.archivedAt)));
  const categories = await db
    .select({ id: category.id })
    .from(category)
    .where(
      and(eq(category.userId, userId), isNull(category.deletedAt), isNull(category.archivedAt)),
    );
  const pms = await db
    .select({ id: paymentMethod.id, accountId: paymentMethod.accountId })
    .from(paymentMethod)
    .where(
      and(
        eq(paymentMethod.userId, userId),
        isNull(paymentMethod.deletedAt),
        isNull(paymentMethod.archivedAt),
      ),
    );
  const projects = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.userId, userId), isNull(project.deletedAt)));
  const projectCats = projects.length
    ? await db
        .select({ id: projectCategory.id, projectId: projectCategory.projectId })
        .from(projectCategory)
        .where(
          and(
            inArray(
              projectCategory.projectId,
              projects.map((p) => p.id),
            ),
            isNull(projectCategory.deletedAt),
          ),
        )
    : [];
  return {
    accounts: new Set(accounts.map((a) => a.id)),
    categories: new Set(categories.map((c) => c.id)),
    paymentMethods: new Map(pms.map((p) => [p.id, p.accountId])),
    projects: new Set(projects.map((p) => p.id)),
    projectCategories: new Map(projectCats.map((c) => [c.id, c.projectId])),
  };
}

/** Comptes touchés par le modèle (deux pour un transfert). */
function templateAccounts(t: Template) {
  return t.type === "transfer" ? [t.fromAccountId, t.toAccountId] : [t.accountId];
}

/** `null` si toutes les références du modèle sont encore utilisables (fonction pure). */
function templateIssue(t: Template, refs: RefState): PausedReason | null {
  if (templateAccounts(t).some((a) => !refs.accounts.has(a))) return "account_unavailable";
  if (t.type === "transfer") return null;
  const parts = t.splits?.length
    ? t.splits
    : [
        {
          categoryId: t.categoryId,
          projectId: t.projectId,
          projectCategoryId: t.projectCategoryId,
        },
      ];
  if (parts.some((p) => p.categoryId && !refs.categories.has(p.categoryId)))
    return "category_unavailable";
  if (t.paymentMethodId && refs.paymentMethods.get(t.paymentMethodId) !== t.accountId)
    return "payment_method_unavailable";
  if (
    parts.some(
      (p) =>
        (p.projectId && !refs.projects.has(p.projectId)) ||
        (p.projectCategoryId && refs.projectCategories.get(p.projectCategoryId) !== p.projectId),
    )
  )
    return "project_unavailable";
  return null;
}

/** Raison d'arrêt d'une règle stockée : illisible ou référence devenue inutilisable. */
function ruleIssue(row: RuleRow, refs: RefState): PausedReason | null {
  const tpl = fromStored(row.template);
  if (!tpl || !safeParseRule(row.rrule)) return "invalid_rule";
  return templateIssue(tpl, refs);
}

async function validateTemplate(tx: Db, userId: string, t: Template, date: string) {
  if (t.type === "transfer") {
    await assertOwned(tx, userId, "account", [t.fromAccountId, t.toAccountId]);
  } else {
    const input = operationInput(t, date);
    const { splits } = buildSplits(input);
    await validateRefs(tx, userId, input, splits);
  }
  // Plus strict que le grand livre : une règle ne vise pas une catégorie archivée.
  const issue = templateIssue(t, await loadRefState(tx, userId));
  if (issue) throw new TRPCError({ code: "BAD_REQUEST", message: PAUSED_MESSAGES[issue] });
}

// ── Verrou et génération ────────────────────────────────────────────────────
/** Sérialise les opérations de récurrence d'un utilisateur jusqu'à la fin de la transaction SQL. */
export async function lockUser(tx: Db, userId: string) {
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

/** Règle `autoPost` ayant au moins une échéance arrivée (à valider, donc à revalider). */
const hasDueAutoPost = (userId: string, today: string) =>
  and(
    eq(recurringRule.autoPost, true),
    sql`exists (select 1 from ${transaction}
      where ${transaction.recurringRuleId} = ${recurringRule.id}
        and ${transaction.userId} = ${userId}
        and ${transaction.status} = 'planned'
        and ${transaction.deletedAt} is null
        and ${transaction.date} <= ${today})`,
  );

/** Arrêt automatique d'une règle dont une référence n'est plus utilisable. */
async function autoPause(
  tx: Tx,
  userId: string,
  ruleId: string,
  today: string,
  reason: PausedReason,
) {
  await tx
    .update(recurringRule)
    .set({ active: false, nextOccurrence: null })
    .where(and(eq(recurringRule.id, ruleId), eq(recurringRule.userId, userId)));
  await dropFuturePlanned(tx, userId, ruleId, today, "auto_pause");
  await audit(tx, userId, "recurring_rule", ruleId, "auto_pause", { reason });
}

/**
 * Génération + validation automatique. Suppose le verrou utilisateur pris.
 * `extraAccounts` / `beforeWrite` : écritures de l'appelant (ex. `updateRule`) exécutées APRÈS le
 * verrouillage des comptes, pour ne jamais tenir un verrou de ligne en attendant un compte.
 */
async function syncInTx(
  tx: Tx,
  userId: string,
  today: string,
  horizon: string,
  {
    extraAccounts = [],
    beforeWrite,
  }: { extraAccounts?: string[]; beforeWrite?: () => Promise<void> } = {},
) {
  let created = 0;
  // 1. Règles à générer ou dont une échéance autoPost est arrivée, verrouillées (ordre des id).
  const selectRules = () =>
    tx
      .select()
      .from(recurringRule)
      .where(
        and(
          eq(recurringRule.userId, userId),
          eq(recurringRule.active, true),
          isNull(recurringRule.deletedAt),
          or(
            and(
              isNotNull(recurringRule.nextOccurrence),
              lte(recurringRule.nextOccurrence, horizon),
            ),
            hasDueAutoPost(userId, today),
          ),
        ),
      )
      .orderBy(asc(recurringRule.id))
      .for("update");
  const parse = (rows: RuleRow[]) =>
    rows.map((row) => ({ row, rule: safeParseRule(row.rrule), tpl: fromStored(row.template) }));
  let parsed = parse(await selectRules());

  // 2. Tous les comptes concernés, verrouillés une seule fois, triés, AVANT toute insertion.
  const dueBefore = await tx
    .select({ accountId: transaction.accountId })
    .from(transaction)
    .innerJoin(recurringRule, eq(recurringRule.id, transaction.recurringRuleId))
    .where(dueAutoPost(userId, today));
  const locked = new Set([
    ...parsed.flatMap((p) => (p.tpl ? templateAccounts(p.tpl) : [])),
    ...dueBefore.map((d) => d.accountId),
    ...extraAccounts,
  ]);
  await lockAccounts(tx, [...locked]);
  if (beforeWrite) {
    await beforeWrite();
    parsed = parse(await selectRules());
  }

  // 3. Revalidation des références (états des comptes stables sous verrou), puis génération.
  const refs = await loadRefState(tx, userId);
  for (const { row, rule, tpl } of parsed) {
    if (!rule || !tpl) {
      await autoPause(tx, userId, row.id, today, "invalid_rule");
      continue;
    }
    const issue = templateIssue(tpl, refs);
    if (issue) {
      await autoPause(tx, userId, row.id, today, issue);
      continue;
    }
    // Filet : jamais d'insertion sur un compte non verrouillé (traitée à la prochaine sync).
    if (templateAccounts(tpl).some((a) => !locked.has(a))) continue;
    if (!row.nextOccurrence || row.nextOccurrence > horizon) continue;
    const limit = row.endDate ? minDate(row.endDate, horizon) : horizon;
    for (const date of occurrencesBetween(rule, row.startDate, row.nextOccurrence, limit)) {
      if (await insertOccurrence(tx, userId, row, tpl, date)) created++;
    }
    await tx
      .update(recurringRule)
      .set({ nextOccurrence: cursorFrom(rule, row.startDate, row.endDate, addDays(limit, 1)) })
      .where(eq(recurringRule.id, row.id));
  }

  // 4. Validation automatique des échéances arrivées (les deux jambes d'un transfert portent la
  // règle). Jamais sur un compte archivé ; une ligne déplacée entre-temps vers un compte non
  // verrouillé est laissée à la prochaine synchronisation.
  const dueRows = await tx
    .select({
      id: transaction.id,
      accountId: transaction.accountId,
      amount: transaction.amount,
      type: transaction.type,
      transferId: transaction.transferId,
    })
    .from(transaction)
    .innerJoin(recurringRule, eq(recurringRule.id, transaction.recurringRuleId))
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(and(dueAutoPost(userId, today), isNull(account.archivedAt), isNull(account.deletedAt)))
    .for("update", { of: transaction });
  const eligible = dueRows.filter((d) => locked.has(d.accountId));
  const legCount = new Map<string, number>();
  for (const d of eligible)
    if (d.transferId) legCount.set(d.transferId, (legCount.get(d.transferId) ?? 0) + 1);
  const due = eligible.filter((d) => !d.transferId || legCount.get(d.transferId) === 2);
  if (due.length) {
    await tx
      .update(transaction)
      .set({ status: "cleared" })
      .where(
        inArray(
          transaction.id,
          due.map((d) => d.id),
        ),
      );
    for (const a of new Set(due.map((d) => d.accountId))) await recomputeBalance(tx, a);
  }
  const posted = due.filter((d) => d.type !== "transfer" || d.amount < 0n).length;
  return { created, posted };
}

/**
 * Génère les occurrences jusqu'à l'horizon (fin du mois suivant, ou `until`, 12 mois au plus) et
 * valide celles des règles `autoPost` arrivées à échéance. Idempotente ; ne prend ni transaction ni
 * verrou s'il n'y a rien à faire (deux lectures indexées). Réservée aux mutations.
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
function toView(row: RuleRow, today: string, pausedReason: PausedReason | null = null) {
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
    /**
     * Règle en pause dont une référence est devenue inutilisable (compte, catégorie, moyen de
     * paiement ou projet archivé / supprimé, ou règle illisible) ; null sinon (pause volontaire).
     */
    pausedReason: row.active ? null : pausedReason,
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

const futurePlannedWhere = (userId: string, ruleId: string, today: string) =>
  and(
    eq(transaction.userId, userId),
    eq(transaction.recurringRuleId, ruleId),
    eq(transaction.status, "planned"),
    isNull(transaction.deletedAt),
    gte(transaction.occurrenceDate, today),
    sql`${transaction.updatedAt} = ${transaction.createdAt}`,
  );

/**
 * Supprime physiquement les occurrences à venir (échéance ≥ aujourd'hui) encore `planned` et jamais
 * modifiées : elles n'ont jamais compté nulle part et seront régénérées. Les occurrences validées,
 * modifiées à la main (updatedAt ≠ createdAt) ou ignorées (supprimées logiquement) sont conservées.
 * Les identifiants supprimés sont journalisés (audit_log, action `drop_planned`).
 */
async function dropFuturePlanned(
  tx: Db,
  userId: string,
  ruleId: string,
  today: string,
  reason: "update" | "pause" | "auto_pause",
) {
  const removed = await tx
    .delete(transaction)
    .where(futurePlannedWhere(userId, ruleId, today))
    .returning({ id: transaction.id });
  if (removed.length) {
    await audit(tx, userId, "recurring_rule", ruleId, "drop_planned", {
      reason,
      transactionIds: removed.map((r) => r.id),
    });
  }
  return removed.length;
}

/** Lecture seule (aucune génération) : les clients appellent `recurring.sync` à l'ouverture. */
export async function listRules(db: Db, userId: string, today: string) {
  const rows = await db
    .select()
    .from(recurringRule)
    .where(and(eq(recurringRule.userId, userId), isNull(recurringRule.deletedAt)))
    .orderBy(asc(recurringRule.createdAt));
  const refs = rows.some((r) => !r.active) ? await loadRefState(db, userId) : null;
  return rows.map((r) => toView(r, today, refs && !r.active ? ruleIssue(r, refs) : null));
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
    const oldTpl = fromStored(old.template);
    const dropped = await tx
      .select({ accountId: transaction.accountId })
      .from(transaction)
      .where(futurePlannedWhere(userId, id, today));
    let row: RuleRow | undefined;
    // Suppression et mise à jour après le verrouillage des comptes (anciens, nouveaux, échéances).
    await syncInTx(tx, userId, today, horizonFor(today), {
      extraAccounts: [
        ...(oldTpl ? templateAccounts(oldTpl) : []),
        ...templateAccounts(input.template),
        ...dropped.map((d) => d.accountId),
      ],
      beforeWrite: async () => {
        const removed = await dropFuturePlanned(tx, userId, id, today, "update");
        [row] = await tx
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
      },
    });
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
      throw new TRPCError({ code: "BAD_REQUEST", message: PAUSED_MESSAGES.invalid_rule });
    if (active) {
      // Reprise refusée tant qu'une référence est inutilisable : il faut d'abord modifier la règle.
      const issue = ruleIssue(old, await loadRefState(tx, userId));
      if (issue) throw new TRPCError({ code: "BAD_REQUEST", message: PAUSED_MESSAGES[issue] });
    } else {
      await dropFuturePlanned(tx, userId, id, today, "pause");
    }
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
/**
 * Échéances du mois (à venir et déjà validées) ; un transfert n'apparaît qu'une fois. Lecture seule :
 * ne montre que les échéances déjà générées (jusqu'à M+1 après `recurring.sync()` ; au-delà, le
 * client appelle d'abord `recurring.sync({ month })`).
 */
export async function upcoming(db: Db, userId: string, month: string, today: string) {
  const { start, endExclusive } = monthRange(month);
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

/**
 * Occurrence `planned` de l'utilisateur et ses jambes (2 pour un transfert), verrouillées.
 * `locked` : comptes déjà verrouillés par l'appelant (dans l'ordre) ; sinon ils le sont ici.
 * `lenient` : renvoie `null` au lieu d'une erreur (échéance disparue, déjà validée ou déplacée vers un
 * compte non verrouillé), pour les traitements par lot.
 */
async function loadPlanned(
  tx: Tx,
  userId: string,
  transactionId: string,
  { locked, lenient = false }: { locked?: ReadonlySet<string>; lenient?: boolean } = {},
): Promise<{ main: TxRow; legs: TxRow[] } | null> {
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
  if (!first) {
    if (lenient) return null;
    throw notFound("Échéance");
  }
  const where = first.transferId
    ? and(eq(transaction.transferId, first.transferId), eq(transaction.userId, userId))
    : eq(transaction.id, first.id);
  let held = locked;
  if (!held) {
    const legsBefore = await tx
      .select({ accountId: transaction.accountId })
      .from(transaction)
      .where(where);
    held = new Set(legsBefore.map((l) => l.accountId));
    await lockAccounts(tx, [...held]);
  }
  const legs: TxRow[] = await tx
    .select()
    .from(transaction)
    .where(and(where, isNull(transaction.deletedAt)))
    .orderBy(asc(transaction.amount))
    .for("update");
  const main = legs.find((l) => l.id === transactionId);
  if (!main) {
    if (lenient) return null;
    throw notFound("Échéance");
  }
  if (legs.some((l) => !held.has(l.accountId))) {
    if (lenient) return null;
    throw new TRPCError({ code: "CONFLICT", message: CONFLICT_MESSAGE });
  }
  if (main.status !== "planned") {
    if (lenient) return null;
    throw new TRPCError({ code: "BAD_REQUEST", message: "Cette échéance est déjà validée" });
  }
  return { main, legs };
}

/** planned → cleared ; montant et date ajustables (R3 : ventilations rééquilibrées au prorata). */
export async function confirmInTx(
  tx: Tx,
  userId: string,
  input: z.output<typeof recurringConfirmInput>,
  batch?: { locked: ReadonlySet<string> },
) {
  const loaded = await loadPlanned(tx, userId, input.transactionId, {
    locked: batch?.locked,
    lenient: !!batch,
  });
  if (!loaded) return null;
  const { main, legs } = loaded;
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
    return (await confirmInTx(tx, userId, input))!;
  });
}

/** Ignore une échéance : suppression logique, jamais régénérée. */
export async function skipOccurrence(db: DbWithTx, userId: string, transactionId: string) {
  return db.transaction(async (tx) => {
    await lockUser(tx, userId);
    const { main, legs } = (await loadPlanned(tx, userId, transactionId))!;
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
      .select({
        id: transaction.id,
        accountId: transaction.accountId,
        transferId: transaction.transferId,
      })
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
    // Tous les comptes concernés (y compris ceux des jambes entrantes), verrouillés une seule fois,
    // triés, avant toute écriture.
    const transferIds = rows.map((r) => r.transferId).filter((x): x is string => !!x);
    const incoming = transferIds.length
      ? await tx
          .select({ accountId: transaction.accountId })
          .from(transaction)
          .where(and(eq(transaction.userId, userId), inArray(transaction.transferId, transferIds)))
      : [];
    const locked = new Set([...rows, ...incoming].map((r) => r.accountId));
    await lockAccounts(tx, [...locked]);
    let count = 0;
    for (const r of rows) {
      if (await confirmInTx(tx, userId, { transactionId: r.id }, { locked })) count++;
    }
    return { count };
  });
}

/**
 * Solde prévisionnel (R6) : solde réel + Σ opérations `planned` datées jusqu'à la fin du mois
 * (y compris les échéances passées non encore validées) + échéances futures pas encore générées,
 * calculées à la volée (lecture seule, aucune écriture). Mois accepté : du mois courant à
 * M+`MAX_HORIZON_MONTHS` ; sinon BAD_REQUEST.
 */
export async function forecast(db: Db, userId: string, month: string, today: string) {
  const current = monthKeyOf(today);
  const last = addMonths(current, MAX_HORIZON_MONTHS);
  if (month < current || month > last) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Prévision possible du mois courant à ${last} seulement`,
    });
  }
  const { endExclusive } = monthRange(month);
  const monthEnd = addDays(endExclusive, -1);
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
  for (const [accountId, amount] of await virtualOccurrences(db, userId, monthEnd)) {
    byAccount.set(accountId, (byAccount.get(accountId) ?? 0n) + amount);
  }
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

/**
 * Montants signés, par compte, des échéances que `syncRecurring` générerait jusqu'à `until` mais qui
 * n'existent pas encore (à partir du curseur, hors échéances déjà présentes ou ignorées, hors règles
 * dont une référence est inutilisable). Lecture seule.
 */
async function virtualOccurrences(db: Db, userId: string, until: string) {
  const out = new Map<string, bigint>();
  const rules = await db.select().from(recurringRule).where(dueRules(userId, until));
  if (!rules.length) return out;
  const refs = await loadRefState(db, userId);
  const from = rules.reduce((m, r) => minDate(m, r.nextOccurrence!), until);
  const existing = await db
    .select({ ruleId: transaction.recurringRuleId, date: transaction.occurrenceDate })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(
          transaction.recurringRuleId,
          rules.map((r) => r.id),
        ),
        gte(transaction.occurrenceDate, from),
        lte(transaction.occurrenceDate, until),
      ),
    );
  const seen = new Set(existing.map((e) => `${e.ruleId}|${e.date}`));
  const add = (accountId: string, amount: bigint) =>
    out.set(accountId, (out.get(accountId) ?? 0n) + amount);
  for (const row of rules) {
    const rule = safeParseRule(row.rrule);
    const tpl = fromStored(row.template);
    if (!rule || !tpl || templateIssue(tpl, refs)) continue;
    const limit = row.endDate ? minDate(row.endDate, until) : until;
    for (const date of occurrencesBetween(rule, row.startDate, row.nextOccurrence!, limit)) {
      if (seen.has(`${row.id}|${date}`)) continue;
      if (tpl.type === "transfer") {
        add(tpl.fromAccountId, -tpl.amount);
        add(tpl.toAccountId, tpl.amount);
      } else {
        add(tpl.accountId, tpl.type === "expense" ? -tpl.amount : tpl.amount);
      }
    }
  }
  return out;
}
