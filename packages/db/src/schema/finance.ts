/** Modèle de données financier — voir docs/modele-donnees.md et ADR 0005. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { currency, id, money, owner, timestamps } from "./columns";

// ── Énumérations ────────────────────────────────────────────────────────────
export const accountType = pgEnum("account_type", [
  "checking",
  "savings_regulated",
  "savings",
  "credit_card",
  "cash",
  "investment",
  "loan",
  "other",
]);
export const dataSource = pgEnum("data_source", ["manual", "import", "bank_sync"]);
export const paymentMethodType = pgEnum("payment_method_type", [
  "debit_card",
  "deferred_card",
  "cheque",
  "transfer",
  "direct_debit",
  "cash",
  "other",
]);
export const categoryKind = pgEnum("category_kind", ["expense", "income"]);
export const categoryGroup = pgEnum("category_group", [
  "fixed",
  "variable",
  "savings",
  "income",
  "system",
]);
export const transactionType = pgEnum("transaction_type", [
  "expense",
  "income",
  "refund",
  "transfer",
  "adjustment",
]);
export const transactionStatus = pgEnum("transaction_status", ["planned", "pending", "cleared"]);
export const budgetPeriodStatus = pgEnum("budget_period_status", ["draft", "active", "closed"]);
export const rolloverMode = pgEnum("rollover_mode", ["none", "carry_remaining", "carry_overspent"]);
export const projectStatus = pgEnum("project_status", [
  "planned",
  "active",
  "completed",
  "archived",
]);
/** `project` : moment précis (daté) ; `envelope` : réserve sans date, utilisable n'importe quand. */
export const projectKind = pgEnum("project_kind", ["project", "envelope"]);

// ── Banques, comptes, moyens de paiement ────────────────────────────────────
export const institution = pgTable("institution", {
  id: id(),
  userId: owner(),
  name: text().notNull(),
  color: text(),
  logo: text(),
  ...timestamps,
});

export const account = pgTable(
  "account",
  {
    id: id(),
    userId: owner(),
    institutionId: uuid().references(() => institution.id, { onDelete: "set null" }),
    name: text().notNull(),
    type: accountType().notNull(),
    initialBalance: money()
      .notNull()
      .default(sql`0`),
    /** Solde matérialisé, mis à jour dans la même transaction SQL que chaque écriture. */
    currentBalance: money()
      .notNull()
      .default(sql`0`),
    currency: currency(),
    openingDate: date({ mode: "string" }).notNull(),
    color: text(),
    icon: text(),
    note: text(),
    includeInNetWorth: boolean().notNull().default(true),
    isDefault: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    source: dataSource().notNull().default("manual"),
    externalId: text(),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

export const paymentMethod = pgTable(
  "payment_method",
  {
    id: id(),
    userId: owner(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: "cascade" }),
    type: paymentMethodType().notNull(),
    name: text().notNull(),
    /** 4 derniers chiffres au plus — jamais le numéro complet. */
    last4: text(),
    color: text(),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check("payment_method_last4_check", sql`${t.last4} IS NULL OR ${t.last4} ~ '^[0-9]{4}$'`),
  ],
);

// ── Catégories ──────────────────────────────────────────────────────────────
export const category = pgTable(
  "category",
  {
    id: id(),
    userId: owner(),
    parentId: uuid().references((): AnyPgColumn => category.id, { onDelete: "set null" }),
    name: text().notNull(),
    kind: categoryKind().notNull(),
    group: categoryGroup().notNull(),
    color: text(),
    icon: text(),
    isSystem: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [index().on(t.userId)],
);

// ── Projets et enveloppes (budgets hors mois) ───────────────────────────────
/**
 * Deux genres partagent la table : le projet, destiné à un moment précis (dates de début et de
 * fin), et l'enveloppe, réserve à utiliser n'importe quand (jamais de date de fin).
 * Pas de budget fixe : le budget d'un projet est la somme de ses dépenses prévues
 * (`project_category.planned`), calculée à la lecture (apps/api/src/services/project.ts).
 */
export const project = pgTable(
  "project",
  {
    id: id(),
    userId: owner(),
    kind: projectKind().notNull().default("project"),
    name: text().notNull(),
    description: text(),
    currency: currency(),
    startDate: date({ mode: "string" }).notNull(),
    endDate: date({ mode: "string" }),
    status: projectStatus().notNull().default("planned"),
    /** R19 : si faux, les dépenses du projet ne consomment pas les postes du budget mensuel. */
    countsInMonthlyBudget: boolean().notNull().default(true),
    linkedAccountId: uuid().references(() => account.id, { onDelete: "set null" }),
    color: text(),
    icon: text(),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId),
    check("project_dates_check", sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
    check("project_envelope_no_end", sql`${t.kind} = 'project' OR ${t.endDate} IS NULL`),
  ],
);

/**
 * Dépense prévue d'un projet (ex. « Canapé », 80 €). Le nom de table historique est conservé :
 * les ventilations s'y rattachent par `transaction_split.project_category_id`.
 */
export const projectCategory = pgTable(
  "project_category",
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** Montant prévu, en centimes. */
    planned: money()
      .notNull()
      .default(sql`0`),
    sortOrder: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index().on(t.projectId),
    check("project_category_planned_positive", sql`${t.planned} >= 0`),
  ],
);

// ── Objectifs d'épargne ─────────────────────────────────────────────────────
/**
 * Progression jamais stockée (packages/domain/src/savings-goal.ts) : part du solde réel du compte
 * lié, répartie par priorité entre les objectifs actifs de ce compte, ou `manualAmount` sans compte.
 */
export const savingsGoal = pgTable(
  "savings_goal",
  {
    id: id(),
    userId: owner(),
    name: text().notNull(),
    targetAmount: money().notNull(),
    currency: currency(),
    targetDate: date({ mode: "string" }),
    /** Compte d'épargne qui finance l'objectif (soft delete : SET NULL ne sert qu'en cas de DELETE). */
    accountId: uuid().references(() => account.id, { onDelete: "set null" }),
    /** Montant « déjà mis de côté » déclaré, seulement sans compte lié. */
    manualAmount: money(),
    /** Projet financé par cet objectif (facultatif). */
    projectId: uuid().references(() => project.id, { onDelete: "set null" }),
    /** Ordre de remplissage : 0 = servi en premier. */
    priority: integer().notNull().default(0),
    color: text(),
    icon: text(),
    archivedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId, t.priority),
    index().on(t.accountId),
    check("savings_goal_target_positive", sql`${t.targetAmount} > 0`),
    check(
      "savings_goal_manual_check",
      sql`${t.manualAmount} IS NULL OR (${t.manualAmount} >= 0 AND ${t.accountId} IS NULL)`,
    ),
  ],
);

// ── Récurrences ─────────────────────────────────────────────────────────────
export const recurringRule = pgTable(
  "recurring_rule",
  {
    id: id(),
    userId: owner(),
    /**
     * Modèle validé par Zod (apps/api/src/services/recurring.ts), montants en chaînes de centimes :
     * opération (`type` expense | income, compte, montant, libellé, catégorie ou ventilations…)
     * ou transfert (`type` transfer, comptes source et destination, montant, libellé).
     */
    template: jsonb().notNull(),
    /** Règle RFC 5545 (sous-ensemble, voir packages/domain/src/recurrence.ts), ex. « FREQ=MONTHLY;BYMONTHDAY=5 ». */
    rrule: text().notNull(),
    /**
     * Point de départ de la règle (DTSTART), toujours fourni par l'API. Pas de défaut (0005) : le
     * CURRENT_DATE de 0004 ne servait qu'à migrer les lignes antérieures à la phase 6.
     */
    startDate: date({ mode: "string" }).notNull(),
    /** Curseur de génération : première occurrence pas encore générée (null = règle terminée). */
    nextOccurrence: date({ mode: "string" }),
    endDate: date({ mode: "string" }),
    autoPost: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId),
    check(
      "recurring_rule_dates_check",
      sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`,
    ),
  ],
);

// ── Transactions et ventilations ────────────────────────────────────────────
export const transaction = pgTable(
  "transaction",
  {
    id: id(),
    userId: owner(),
    /**
     * NO ACTION (contrôle en fin d'instruction) : la suppression de l'utilisateur (RGPD) efface
     * comptes et transactions dans la même cascade, mais un DELETE isolé d'un compte utilisé
     * reste refusé. RESTRICT bloquait la cascade ; CASCADE aurait effacé des transactions en silence.
     */
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: "no action" }),
    type: transactionType().notNull(),
    /** Signé : négatif = sortie du compte, positif = entrée. */
    amount: money().notNull(),
    currency: currency(),
    date: date({ mode: "string" }).notNull(),
    valueDate: date({ mode: "string" }),
    label: text().notNull(),
    payee: text(),
    paymentMethodId: uuid().references(() => paymentMethod.id, { onDelete: "set null" }),
    /** Identifiant commun aux deux jambes d'un transfert. */
    transferId: uuid(),
    refundOfId: uuid().references((): AnyPgColumn => transaction.id, { onDelete: "set null" }),
    recurringRuleId: uuid().references(() => recurringRule.id, { onDelete: "set null" }),
    /**
     * Date d'échéance prévue par la règle (la date réelle `date` peut être ajustée à la validation).
     * Clé d'idempotence de la génération avec `recurringRuleId`.
     */
    occurrenceDate: date({ mode: "string" }),
    status: transactionStatus().notNull().default("cleared"),
    isExceptional: boolean().notNull().default(false),
    note: text(),
    source: dataSource().notNull().default("manual"),
    externalId: text(),
    importHash: text(),
    ...timestamps,
  },
  (t) => [
    index().on(t.userId, t.date),
    index().on(t.accountId, t.date),
    index().on(t.transferId),
    /**
     * Génération idempotente : une seule occurrence par règle et par échéance (pour un transfert,
     * la jambe sortante). Les lignes supprimées logiquement (échéance ignorée) restent dans l'index :
     * une échéance ignorée n'est jamais régénérée.
     */
    uniqueIndex("transaction_recurring_occurrence_unique")
      .on(t.recurringRuleId, t.occurrenceDate)
      .where(
        sql`${t.recurringRuleId} IS NOT NULL AND (${t.type} <> 'transfer' OR ${t.amount} < 0)`,
      ),
    /**
     * Import de relevés : une ligne de relevé n'est importée qu'une fois par compte. Les lignes
     * supprimées restent dans l'index : une opération importée puis supprimée n'est pas recréée.
     */
    uniqueIndex("transaction_import_unique")
      .on(t.accountId, t.importHash)
      .where(sql`${t.importHash} IS NOT NULL`),
    check("transaction_amount_nonzero", sql`${t.amount} <> 0`),
    check(
      "transaction_sign_check",
      sql`(${t.type} = 'expense' AND ${t.amount} < 0) OR (${t.type} IN ('income','refund') AND ${t.amount} > 0) OR ${t.type} IN ('transfer','adjustment')`,
    ),
    check(
      "transaction_transfer_check",
      sql`(${t.type} = 'transfer') = (${t.transferId} IS NOT NULL)`,
    ),
    /** Une écriture issue d'une règle porte toujours son échéance (clé d'idempotence). */
    check(
      "transaction_recurring_occurrence_check",
      sql`${t.recurringRuleId} IS NULL OR ${t.occurrenceDate} IS NOT NULL`,
    ),
  ],
);

export const transactionSplit = pgTable(
  "transaction_split",
  {
    id: id(),
    transactionId: uuid()
      .notNull()
      .references(() => transaction.id, { onDelete: "cascade" }),
    amount: money().notNull(),
    /** NO ACTION, même raisonnement que `transaction.accountId`. */
    categoryId: uuid().references(() => category.id, { onDelete: "no action" }),
    projectId: uuid().references(() => project.id, { onDelete: "set null" }),
    projectCategoryId: uuid().references(() => projectCategory.id, { onDelete: "set null" }),
    budgetLineId: uuid().references(() => budgetLine.id, { onDelete: "set null" }),
    note: text(),
  },
  (t) => [
    index().on(t.transactionId),
    index().on(t.categoryId),
    index().on(t.projectId),
    check("transaction_split_amount_nonzero", sql`${t.amount} <> 0`),
  ],
);

// ── Budgets mensuels ────────────────────────────────────────────────────────
export const budgetGroup = pgTable("budget_group", {
  id: id(),
  userId: owner(),
  name: text().notNull(),
  sortOrder: integer().notNull().default(0),
  ...timestamps,
});

export const budgetPeriod = pgTable(
  "budget_period",
  {
    id: id(),
    userId: owner(),
    /** Premier jour du mois budgétaire. */
    month: date({ mode: "string" }).notNull(),
    expectedIncome: money(),
    status: budgetPeriodStatus().notNull().default("draft"),
    copiedFromId: uuid().references((): AnyPgColumn => budgetPeriod.id, { onDelete: "set null" }),
    note: text(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex()
      .on(t.userId, t.month)
      .where(sql`${t.deletedAt} IS NULL`),
    check("budget_period_first_day", sql`EXTRACT(DAY FROM ${t.month}) = 1`),
  ],
);

export const budgetLine = pgTable(
  "budget_line",
  {
    id: id(),
    budgetPeriodId: uuid()
      .notNull()
      .references(() => budgetPeriod.id, { onDelete: "cascade" }),
    budgetGroupId: uuid().references(() => budgetGroup.id, { onDelete: "set null" }),
    categoryId: uuid().references(() => category.id, { onDelete: "set null" }),
    accountId: uuid().references(() => account.id, { onDelete: "set null" }),
    /**
     * Versement du mois dans une enveloppe : le montant prévu est mis de côté (il compte dans le
     * budget du mois) et grossit la réserve de l'enveloppe. Ligne sans catégorie.
     */
    projectId: uuid().references(() => project.id, { onDelete: "set null" }),
    name: text().notNull(),
    planned: money().notNull(),
    rollover: rolloverMode().notNull().default("none"),
    color: text(),
    note: text(),
    sortOrder: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index().on(t.budgetPeriodId),
    index().on(t.projectId),
    check("budget_line_planned_positive", sql`${t.planned} >= 0`),
    check(
      "budget_line_envelope_no_category",
      sql`${t.projectId} IS NULL OR ${t.categoryId} IS NULL`,
    ),
  ],
);

// ── Journal d'audit ─────────────────────────────────────────────────────────
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    userId: owner(),
    entity: text().notNull(),
    entityId: uuid().notNull(),
    action: text().notNull(),
    diff: jsonb(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId, t.entity, t.entityId)],
);

/**
 * Jeton personnel d'un widget de bureau : lecture seule du budget du mois (GET /api/widget/budget),
 * aucun autre accès. Seule l'empreinte SHA-256 est stockée ; le jeton n'est montré qu'à la création.
 */
export const widgetToken = pgTable(
  "widget_token",
  {
    id: id(),
    userId: owner(),
    tokenHash: text().notNull().unique(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.userId)],
);
