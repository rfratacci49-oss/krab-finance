/**
 * Données personnelles (RGPD, audit E3) : export complet (portabilité, art. 20) et purge des données
 * arrivées en fin de durée de conservation. La suppression du compte (art. 17) passe par Better Auth
 * (POST /api/auth/delete-user, voir auth.ts) et la cascade ON DELETE du schéma.
 */
import { type Database, and, eq, inArray, isNotNull, lt, or, schema, sql } from "@krab/db";
import { todayInParis } from "./recurring";

const {
  user,
  session,
  authAccount,
  verification,
  institution,
  account,
  paymentMethod,
  category,
  project,
  projectCategory,
  recurringRule,
  savingsGoal,
  transaction,
  transactionSplit,
  budgetGroup,
  budgetPeriod,
  budgetLine,
  auditLog,
  widgetToken,
} = schema;

/** Valeur sérialisable en JSON pur : montants `bigint` → chaîne de centimes, dates → ISO 8601. */
export type Jsonify<T> = T extends bigint
  ? string
  : T extends Date
    ? string
    : T extends (infer U)[]
      ? Jsonify<U>[]
      : T extends object
        ? { [K in keyof T]: Jsonify<T[K]> }
        : T;

function jsonify<T>(value: T): Jsonify<T> {
  if (typeof value === "bigint") return value.toString() as Jsonify<T>;
  if (value instanceof Date) return value.toISOString() as Jsonify<T>;
  if (Array.isArray(value)) return value.map(jsonify) as Jsonify<T>;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonify(v)])) as Jsonify<T>;
  }
  return value as Jsonify<T>;
}

export const EXPORT_FORMAT = "krab-finance-export";
export const EXPORT_VERSION = 1;

/**
 * Toutes les données de l'utilisateur, y compris les lignes supprimées logiquement (`deletedAt`).
 * Exclus : jetons de session, empreintes des jetons de widget, empreinte du mot de passe et jetons OAuth (secrets, pas des données
 * de l'utilisateur au sens de la portabilité). Lecture dans un instantané cohérent.
 */
export async function exportUserData(db: Database, userId: string, now = new Date()) {
  const data = await db.transaction(
    async (tx) => {
      const [profile] = await tx
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerified,
          defaultCurrency: user.defaultCurrency,
          locale: user.locale,
          monthStartDay: user.monthStartDay,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        })
        .from(user)
        .where(eq(user.id, userId));
      const sessions = await tx
        .select({
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          expiresAt: session.expiresAt,
          ipAddress: session.ipAddress,
          userAgent: session.userAgent,
        })
        .from(session)
        .where(eq(session.userId, userId))
        .orderBy(session.createdAt);
      const credentials = await tx
        .select({
          providerId: authAccount.providerId,
          createdAt: authAccount.createdAt,
          updatedAt: authAccount.updatedAt,
        })
        .from(authAccount)
        .where(eq(authAccount.userId, userId));
      const institutions = await tx
        .select()
        .from(institution)
        .where(eq(institution.userId, userId));
      const accounts = await tx
        .select()
        .from(account)
        .where(eq(account.userId, userId))
        .orderBy(account.createdAt);
      const paymentMethods = await tx
        .select()
        .from(paymentMethod)
        .where(eq(paymentMethod.userId, userId));
      const categories = await tx
        .select()
        .from(category)
        .where(eq(category.userId, userId))
        .orderBy(category.sortOrder);
      const projects = await tx.select().from(project).where(eq(project.userId, userId));
      const projectCategories = projects.length
        ? await tx
            .select()
            .from(projectCategory)
            .where(
              inArray(
                projectCategory.projectId,
                projects.map((p) => p.id),
              ),
            )
        : [];
      const recurringRules = await tx
        .select()
        .from(recurringRule)
        .where(eq(recurringRule.userId, userId));
      const savingsGoals = await tx
        .select()
        .from(savingsGoal)
        .where(eq(savingsGoal.userId, userId))
        .orderBy(savingsGoal.priority, savingsGoal.createdAt);
      const transactions = await tx
        .select()
        .from(transaction)
        .where(eq(transaction.userId, userId))
        .orderBy(transaction.date, transaction.createdAt);
      const transactionSplits = await tx
        .select({ split: transactionSplit })
        .from(transactionSplit)
        .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
        .where(eq(transaction.userId, userId))
        .then((rows) => rows.map((r) => r.split));
      const budgetGroups = await tx
        .select()
        .from(budgetGroup)
        .where(eq(budgetGroup.userId, userId));
      const budgetPeriods = await tx
        .select()
        .from(budgetPeriod)
        .where(eq(budgetPeriod.userId, userId))
        .orderBy(budgetPeriod.month);
      const budgetLines = await tx
        .select({ line: budgetLine })
        .from(budgetLine)
        .innerJoin(budgetPeriod, eq(budgetPeriod.id, budgetLine.budgetPeriodId))
        .where(eq(budgetPeriod.userId, userId))
        .then((rows) => rows.map((r) => r.line));
      const auditEntries = await tx
        .select()
        .from(auditLog)
        .where(eq(auditLog.userId, userId))
        .orderBy(auditLog.at);
      const widgetTokens = await tx
        .select({
          createdAt: widgetToken.createdAt,
          expiresAt: widgetToken.expiresAt,
          revokedAt: widgetToken.revokedAt,
          lastUsedAt: widgetToken.lastUsedAt,
        })
        .from(widgetToken)
        .where(eq(widgetToken.userId, userId))
        .orderBy(widgetToken.createdAt);
      return {
        profile: profile ?? null,
        sessions,
        credentials,
        institutions,
        accounts,
        paymentMethods,
        categories,
        projects,
        projectCategories,
        recurringRules,
        savingsGoals,
        transactions,
        transactionSplits,
        budgetGroups,
        budgetPeriods,
        budgetLines,
        auditLog: auditEntries,
        widgetTokens,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return jsonify({
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now,
    /** Montants : entiers en centimes, sous forme de chaînes (ex. « -1250 » = -12,50 €). */
    amountUnit: "cents" as const,
    ...data,
  });
}

export type UserDataExport = Awaited<ReturnType<typeof exportUserData>>;

// ── Durées de conservation (docs/api.md) ─────────────────────────────────────
export const RETENTION = {
  /** Journal d'audit : 12 mois. */
  auditLogMonths: 12,
  /** Lignes supprimées logiquement (transactions, lignes de budget) : 30 jours. */
  softDeletedDays: 30,
} as const;

export interface PurgeResult {
  sessions: number;
  verifications: number;
  auditLog: number;
  transactions: number;
  budgetLines: number;
  widgetTokens: number;
}

/**
 * Purge, en une transaction SQL : sessions et jetons de vérification expirés, journal d'audit de plus
 * de 12 mois, transactions et lignes de budget supprimées logiquement depuis plus de 30 jours,
 * jetons de widget expirés ou révoqués depuis plus de 30 jours.
 * Sans effet sur les soldes ni les statistiques : ces lignes en sont déjà exclues.
 *
 * Exception : une échéance récurrente ignorée (supprimée logiquement) dont l'échéance est encore à
 * venir (`occurrence_date` ≥ aujourd'hui à Paris) et dont la règle existe toujours est conservée :
 * c'est elle qui, via l'index unique (règle, échéance), empêche sa régénération par une reprise ou
 * une modification de la règle. Elle est purgée une fois l'échéance passée (la génération ne
 * remonte jamais avant aujourd'hui) ou la règle supprimée.
 */
export async function purgeExpiredData(db: Database, now = new Date()): Promise<PurgeResult> {
  const auditCutoff = new Date(now);
  auditCutoff.setUTCMonth(auditCutoff.getUTCMonth() - RETENTION.auditLogMonths);
  const softDeleteCutoff = new Date(now.getTime() - RETENTION.softDeletedDays * 86_400_000);

  return db.transaction(async (tx) => {
    const sessions = await tx
      .delete(session)
      .where(lt(session.expiresAt, now))
      .returning({ id: session.id });
    const verifications = await tx
      .delete(verification)
      .where(lt(verification.expiresAt, now))
      .returning({ id: verification.id });
    const audits = await tx
      .delete(auditLog)
      .where(lt(auditLog.at, auditCutoff))
      .returning({ id: auditLog.id });
    // Ventilations supprimées en cascade ; un remboursement qui pointait dessus passe à NULL.
    const today = todayInParis(now);
    const transactions = await tx
      .delete(transaction)
      .where(
        and(
          isNotNull(transaction.deletedAt),
          lt(transaction.deletedAt, softDeleteCutoff),
          sql`not (
            ${transaction.recurringRuleId} is not null
            and ${transaction.occurrenceDate} >= ${today}
            and exists (
              select 1 from ${recurringRule}
              where ${recurringRule.id} = ${transaction.recurringRuleId}
                and ${recurringRule.deletedAt} is null
            )
          )`,
        ),
      )
      .returning({ id: transaction.id });
    const budgetLines = await tx
      .delete(budgetLine)
      .where(and(isNotNull(budgetLine.deletedAt), lt(budgetLine.deletedAt, softDeleteCutoff)))
      .returning({ id: budgetLine.id });
    // Jetons de widget expirés ou révoqués depuis plus de 30 jours.
    const widgetTokens = await tx
      .delete(widgetToken)
      .where(
        or(
          lt(widgetToken.expiresAt, softDeleteCutoff),
          lt(widgetToken.revokedAt, softDeleteCutoff),
        ),
      )
      .returning({ id: widgetToken.id });
    return {
      sessions: sessions.length,
      verifications: verifications.length,
      auditLog: audits.length,
      transactions: transactions.length,
      budgetLines: budgetLines.length,
      widgetTokens: widgetTokens.length,
    };
  });
}
