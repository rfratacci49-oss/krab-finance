/**
 * Schémas Zod partagés : mêmes règles pour les formulaires (web, mobile) et l'API.
 * Les montants sont saisis en texte (« 12,50 ») et convertis en centimes `bigint`.
 */
import { MoneyParseError, parseMoney } from "@krab/domain";
import { z } from "zod";

// Validation sans compilation JIT (`new Function`) : compatible avec la CSP stricte du web
// (pas de 'unsafe-eval'). Coût négligeable pour nos schémas.
z.config({ jitless: true });

/**
 * Plafond métier d'un montant saisi : 999 999 999,99 € (en centimes). Laisse une large marge avant
 * le débordement des sommes `bigint` en base (2^63 centimes) et des agrégats statistiques.
 */
export const MAX_AMOUNT_CENTS = 99_999_999_999n;
/** Longueur maximale d'un montant saisi en texte (avant analyse). */
export const MAX_AMOUNT_TEXT_LENGTH = 32;

const AMOUNT_TOO_LARGE = "Montant trop élevé (999 999 999,99 € au plus)";

/** Montant saisi par l'utilisateur → centimes. Borné en longueur puis en valeur absolue. */
export const moneyInput = z
  .union([z.string().max(MAX_AMOUNT_TEXT_LENGTH, "Montant invalide"), z.bigint()])
  .transform((value, ctx) => {
    let cents: bigint;
    if (typeof value === "bigint") {
      cents = value;
    } else {
      try {
        cents = parseMoney(value);
      } catch (e) {
        ctx.addIssue({
          code: "custom",
          message: e instanceof MoneyParseError ? "Montant invalide" : String(e),
        });
        return z.NEVER;
      }
    }
    if (cents > MAX_AMOUNT_CENTS || cents < -MAX_AMOUNT_CENTS) {
      ctx.addIssue({ code: "custom", message: AMOUNT_TOO_LARGE });
      return z.NEVER;
    }
    return cents;
  });

export const positiveMoneyInput = moneyInput.refine((v) => v > 0n, "Le montant doit être positif");

export const isoDate = z.iso.date({ message: "Date invalide (AAAA-MM-JJ)" }).max(10);
export const monthKey = z
  .string()
  .max(7)
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mois invalide (AAAA-MM)");
export const hexColor = z
  .string()
  .max(7)
  .regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide");

export const ACCOUNT_TYPES = [
  "checking",
  "savings_regulated",
  "savings",
  "credit_card",
  "cash",
  "investment",
  "loan",
  "other",
] as const;

export const ACCOUNT_TYPE_LABELS: Record<(typeof ACCOUNT_TYPES)[number], string> = {
  checking: "Compte courant",
  savings_regulated: "Livret réglementé",
  savings: "Compte d'épargne",
  credit_card: "Carte à débit différé",
  cash: "Espèces",
  investment: "Investissement",
  loan: "Prêt",
  other: "Autre",
};

export const accountCreateInput = z.object({
  name: z.string().trim().min(1, "Le nom est requis").max(80),
  type: z.enum(ACCOUNT_TYPES),
  institutionId: z.uuid().nullish(),
  initialBalance: moneyInput.default(0n),
  openingDate: isoDate,
  color: hexColor.nullish(),
  icon: z.string().max(40).nullish(),
  note: z.string().max(500).nullish(),
  includeInNetWorth: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});
export type AccountCreateInput = z.input<typeof accountCreateInput>;

export const accountUpdateInput = accountCreateInput
  .omit({ initialBalance: true })
  .partial()
  .extend({ id: z.uuid() });

export const idInput = z.object({ id: z.uuid() });

// ── Transactions ─────────────────────────────────────────────────────────────
export const splitInput = z.object({
  amount: positiveMoneyInput,
  categoryId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
  projectCategoryId: z.uuid().nullish(),
  note: z.string().max(500).nullish(),
});

const transactionBase = z.object({
  type: z.enum(["expense", "income", "refund"]),
  accountId: z.uuid(),
  /** Toujours positif : le type donne le sens. */
  amount: positiveMoneyInput,
  date: isoDate,
  label: z.string().trim().min(1, "Le libellé est requis").max(140),
  payee: z.string().trim().max(140).nullish(),
  categoryId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
  projectCategoryId: z.uuid().nullish(),
  /** Ventilation détaillée ; absente = une seule ventilation (catégorie / projet ci-dessus). */
  splits: z.array(splitInput).min(1).max(20).optional(),
  paymentMethodId: z.uuid().nullish(),
  refundOfId: z.uuid().nullish(),
  status: z.enum(["planned", "pending", "cleared"]).default("cleared"),
  isExceptional: z.boolean().default(false),
  note: z.string().max(1000).nullish(),
});

export const transactionCreateInput = transactionBase;
export type TransactionCreateInput = z.input<typeof transactionCreateInput>;
/** Horodatage : `Date` (superjson) ou chaîne ISO 8601 avec fuseau. */
const timestampInput = z.union([
  z.date(),
  z.iso
    .datetime({ offset: true, message: "Horodatage invalide" })
    .max(40)
    .transform((s) => new Date(s)),
]);

/**
 * Modification : remplace la transaction. Sans `splits` NI `categoryId` / `projectId` /
 * `projectCategoryId`, les ventilations existantes sont conservées et, si le montant change,
 * rééquilibrées proportionnellement (règle R3).
 */
export const transactionUpdateInput = transactionBase.extend({
  id: z.uuid(),
  /** `updatedAt` lu par le client : s'il ne correspond plus, la modification est refusée (CONFLICT). */
  expectedUpdatedAt: timestampInput.optional(),
});

export const transferCreateInput = z
  .object({
    fromAccountId: z.uuid(),
    toAccountId: z.uuid(),
    amount: positiveMoneyInput,
    date: isoDate,
    label: z.string().trim().min(1).max(140).default("Virement interne"),
    note: z.string().max(1000).nullish(),
  })
  .refine((t) => t.fromAccountId !== t.toAccountId, {
    message: "Choisis deux comptes différents",
    path: ["toAccountId"],
  });

export const balanceAdjustmentInput = z.object({
  accountId: z.uuid(),
  /** Solde réel constaté (peut être négatif). */
  targetBalance: moneyInput,
  date: isoDate,
  note: z.string().max(1000).nullish(),
});

export const transactionListInput = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  accountId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  types: z
    .array(z.enum(["expense", "income", "refund", "transfer", "adjustment"]))
    .max(5)
    .optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).max(100_000).default(0),
});

// ── Catégories ───────────────────────────────────────────────────────────────
export const categoryCreateInput = z.object({
  name: z.string().trim().min(1, "Le nom est requis").max(60),
  kind: z.enum(["expense", "income"]),
  group: z.enum(["fixed", "variable", "savings", "income"]),
  parentId: z.uuid().nullish(),
  color: hexColor.nullish(),
  icon: z.string().max(40).nullish(),
});
export const categoryUpdateInput = categoryCreateInput.partial().extend({ id: z.uuid() });
/** Catégories les plus utilisées dans les transactions récentes (ajout rapide mobile). */
export const categoryRecentInput = z.object({
  kind: z.enum(["expense", "income"]),
  limit: z.number().int().min(1).max(20).default(6),
});

// ── Budgets mensuels ─────────────────────────────────────────────────────────
export const budgetLineInput = z.object({
  id: z.uuid().optional(),
  month: monthKey,
  name: z.string().trim().min(1, "Le nom est requis").max(80),
  categoryId: z.uuid().nullish(),
  accountId: z.uuid().nullish(),
  planned: moneyInput.refine((v) => v >= 0n, "Le montant doit être positif ou nul"),
  rollover: z.enum(["none", "carry_remaining", "carry_overspent"]).default("none"),
  color: hexColor.nullish(),
  note: z.string().max(500).nullish(),
});
export const monthInput = z.object({ month: monthKey });

// ── Projets ──────────────────────────────────────────────────────────────────
export const PROJECT_STATUSES = ["planned", "active", "completed", "archived"] as const;
export const PROJECT_STATUS_LABELS: Record<(typeof PROJECT_STATUSES)[number], string> = {
  planned: "À venir",
  active: "En cours",
  completed: "Terminé",
  archived: "Archivé",
};
export const projectCreateInput = z
  .object({
    name: z.string().trim().min(1, "Le nom est requis").max(80),
    description: z.string().max(1000).nullish(),
    target: moneyInput.refine((v) => v >= 0n, "Le montant doit être positif ou nul"),
    startDate: isoDate,
    endDate: isoDate.nullish(),
    status: z.enum(PROJECT_STATUSES).default("planned"),
    countsInMonthlyBudget: z.boolean().default(true),
    color: hexColor.nullish(),
    categories: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  })
  .refine((p) => !p.endDate || p.endDate >= p.startDate, {
    message: "La date de fin doit suivre la date de début",
    path: ["endDate"],
  });
export const projectUpdateInput = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(1000).nullish(),
  target: moneyInput.refine((v) => v >= 0n).optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.nullish(),
  status: z.enum(PROJECT_STATUSES).optional(),
  countsInMonthlyBudget: z.boolean().optional(),
  color: hexColor.nullish(),
});

// ── Statistiques ─────────────────────────────────────────────────────────────
export const evolutionInput = z.object({
  endMonth: monthKey,
  months: z.number().int().min(1).max(36).default(12),
});

// ── Moyens de paiement ───────────────────────────────────────────────────────
export const PAYMENT_METHOD_TYPES = [
  "debit_card",
  "deferred_card",
  "cheque",
  "transfer",
  "direct_debit",
  "cash",
  "other",
] as const;
export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHOD_TYPES)[number], string> = {
  debit_card: "Carte (débit immédiat)",
  deferred_card: "Carte (débit différé)",
  cheque: "Chèque",
  transfer: "Virement",
  direct_debit: "Prélèvement",
  cash: "Espèces",
  other: "Autre",
};
export const paymentMethodCreateInput = z.object({
  accountId: z.uuid(),
  type: z.enum(PAYMENT_METHOD_TYPES),
  name: z.string().trim().min(1, "Le nom est requis").max(60),
  /** 4 derniers chiffres au plus : jamais le numéro complet. */
  last4: z
    .string()
    .regex(/^\d{4}$/, "4 chiffres")
    .nullish(),
  color: hexColor.nullish(),
});

// ── Compte utilisateur (RGPD) ────────────────────────────────────────────────
/** Nom affiché à l'inscription ou dans le profil. */
export const MAX_USER_NAME_LENGTH = 80;
