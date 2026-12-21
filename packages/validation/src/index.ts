/**
 * Schémas Zod partagés : mêmes règles pour les formulaires (web, mobile) et l'API.
 * Les montants sont saisis en texte (« 12,50 ») et convertis en centimes `bigint`.
 */
import {
  MAX_RECURRENCE_INTERVAL,
  MoneyParseError,
  RECURRENCE_FREQUENCIES,
  RECURRENCE_WEEKDAYS,
  RecurrenceError,
  normalizeRule,
  parseMoney,
  redactBankLabel,
  cleanLabel,
} from "@krab/domain";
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
export const budgetLineInput = z
  .object({
    id: z.uuid().optional(),
    month: monthKey,
    name: z.string().trim().min(1, "Le nom est requis").max(80),
    categoryId: z.uuid().nullish(),
    accountId: z.uuid().nullish(),
    /** Enveloppe alimentée par cette ligne (versement du mois) ; exclusif d'une catégorie. */
    projectId: z.uuid().nullish(),
    planned: moneyInput.refine((v) => v >= 0n, "Le montant doit être positif ou nul"),
    rollover: z.enum(["none", "carry_remaining", "carry_overspent"]).default("none"),
    color: hexColor.nullish(),
    note: z.string().max(500).nullish(),
  })
  .refine((l) => !(l.projectId && l.categoryId), {
    message: "Un versement dans une enveloppe ne suit pas de catégorie",
    path: ["categoryId"],
  });
export const monthInput = z.object({ month: monthKey });

// ── Projets et enveloppes ────────────────────────────────────────────────────
/**
 * Projet : destiné à un moment précis (déménagement, vacances d'été…), daté.
 * Enveloppe : réserve à utiliser n'importe quand (cadeaux, imprévus voiture…), sans date de fin.
 */
export const PROJECT_KINDS = ["project", "envelope"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export const PROJECT_KIND_LABELS: Record<ProjectKind, string> = {
  project: "Projet",
  envelope: "Enveloppe",
};
export const PROJECT_STATUSES = ["planned", "active", "completed", "archived"] as const;
export const PROJECT_STATUS_LABELS: Record<(typeof PROJECT_STATUSES)[number], string> = {
  planned: "À venir",
  active: "En cours",
  completed: "Terminé",
  archived: "Archivé",
};
/** Dépense prévue d'un projet (ex. « Canapé », 80 €) : le budget du projet en est la somme. */
const plannedExpenseName = z.string().trim().min(1, "Le nom est requis").max(60);
const plannedExpenseAmount = moneyInput.refine(
  (v) => v >= 0n,
  "Le montant doit être positif ou nul",
);
export const plannedExpenseInput = z.object({
  name: plannedExpenseName,
  amount: plannedExpenseAmount,
});
export const projectCreateInput = z
  .object({
    kind: z.enum(PROJECT_KINDS).default("project"),
    name: z.string().trim().min(1, "Le nom est requis").max(80),
    description: z.string().max(1000).nullish(),
    startDate: isoDate,
    endDate: isoDate.nullish(),
    status: z.enum(PROJECT_STATUSES).default("planned"),
    countsInMonthlyBudget: z.boolean().default(true),
    color: hexColor.nullish(),
    expenses: z.array(plannedExpenseInput).max(50).default([]),
  })
  .refine((p) => !p.endDate || p.endDate >= p.startDate, {
    message: "La date de fin doit suivre la date de début",
    path: ["endDate"],
  })
  .refine((p) => p.kind === "project" || !p.endDate, {
    message: "Une enveloppe n'a pas de date de fin",
    path: ["endDate"],
  });
export const projectUpdateInput = z.object({
  id: z.uuid(),
  /** Passer en enveloppe efface la date de fin. */
  kind: z.enum(PROJECT_KINDS).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(1000).nullish(),
  startDate: isoDate.optional(),
  endDate: isoDate.nullish(),
  status: z.enum(PROJECT_STATUSES).optional(),
  countsInMonthlyBudget: z.boolean().optional(),
  color: hexColor.nullish(),
});
export const plannedExpenseCreateInput = plannedExpenseInput.extend({ projectId: z.uuid() });
export const plannedExpenseUpdateInput = z.object({
  id: z.uuid(),
  name: plannedExpenseName.optional(),
  amount: plannedExpenseAmount.optional(),
});

// ── Objectifs d'épargne ──────────────────────────────────────────────────────
export const GOAL_STATUS_LABELS = {
  reached: "Atteint",
  ahead: "En avance",
  behind: "En retard",
  no_deadline: "Sans échéance",
  archived: "Archivé",
} as const;

const nonNegativeMoneyInput = moneyInput.refine(
  (v) => v >= 0n,
  "Le montant doit être positif ou nul",
);
const ONE_SOURCE = {
  message: "Choisis un compte lié OU un montant déjà mis de côté, pas les deux",
  path: ["manualAmount"],
};

const goalFields = z.object({
  name: z.string().trim().min(1, "Le nom est requis").max(80),
  targetAmount: positiveMoneyInput,
  /** Date cible facultative (sans elle : pas d'effort mensuel, statut « sans échéance »). */
  targetDate: isoDate.nullish(),
  /** Compte qui finance l'objectif : sa part du solde est la progression. */
  accountId: z.uuid().nullish(),
  /** Sans compte lié : montant déjà mis de côté, saisi à la main. */
  manualAmount: nonNegativeMoneyInput.nullish(),
  projectId: z.uuid().nullish(),
  color: hexColor.nullish(),
  icon: z.string().max(40).nullish(),
});
export const goalCreateInput = goalFields.refine(
  (g) => !(g.accountId && g.manualAmount != null),
  ONE_SOURCE,
);
export type GoalCreateInput = z.input<typeof goalCreateInput>;
/**
 * Modification partielle. Choisir un compte (`accountId` non nul) efface le montant saisi ;
 * passer `accountId: null` détache le compte (le montant saisi peut alors être fourni).
 */
export const goalUpdateInput = goalFields
  .partial()
  .extend({ id: z.uuid() })
  .refine((g) => !(g.accountId && g.manualAmount != null), ONE_SOURCE);
export type GoalUpdateInput = z.input<typeof goalUpdateInput>;
/** Nouvel ordre de remplissage : identifiants du premier servi au dernier. */
export const goalReorderInput = z.object({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, "Identifiants en double"),
});
export const goalArchiveInput = z.object({ id: z.uuid(), archived: z.boolean().default(true) });
export const goalCompleteInput = z.object({ id: z.uuid(), completed: z.boolean().default(true) });
export const goalListInput = z
  .object({ includeArchived: z.boolean().default(false) })
  .default({ includeArchived: false });
export const goalSuggestRecurringInput = z.object({
  id: z.uuid(),
  /** Compte débité ; défaut : compte par défaut, sinon premier compte courant actif. */
  fromAccountId: z.uuid().optional(),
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

// ── Récurrences ──────────────────────────────────────────────────────────────
export const RECURRENCE_FREQUENCY_LABELS: Record<(typeof RECURRENCE_FREQUENCIES)[number], string> =
  {
    WEEKLY: "Toutes les semaines",
    MONTHLY: "Tous les mois",
    YEARLY: "Tous les ans",
  };
export const WEEKDAY_LABELS: Record<(typeof RECURRENCE_WEEKDAYS)[number], string> = {
  MO: "Lundi",
  TU: "Mardi",
  WE: "Mercredi",
  TH: "Jeudi",
  FR: "Vendredi",
  SA: "Samedi",
  SU: "Dimanche",
};

/**
 * Règle structurée (sous-ensemble RFC 5545, voir `@krab/domain` recurrence.ts) :
 * MONTHLY + `byMonthDay` (1..31, -1 = dernier jour), WEEKLY + `byDay`, YEARLY (date de début).
 * Sans `byMonthDay` / `byDay`, le jour de la date de début est utilisé.
 */
export const recurrenceRuleInput = z
  .object({
    freq: z.enum(RECURRENCE_FREQUENCIES),
    interval: z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL).default(1),
    byMonthDay: z.number().int().min(-1).max(31).optional(),
    byDay: z.array(z.enum(RECURRENCE_WEEKDAYS)).min(1).max(7).optional(),
  })
  .transform((rule, ctx) => {
    try {
      return normalizeRule(rule);
    } catch (e) {
      ctx.addIssue({
        code: "custom",
        message: e instanceof RecurrenceError ? e.message : "Règle de récurrence invalide",
      });
      return z.NEVER;
    }
  });

const recurringLabel = z.string().trim().min(1, "Le libellé est requis").max(140);

/** Modèle d'une dépense ou d'un revenu récurrent (mêmes champs qu'une transaction, sans date). */
export const recurringOperationTemplate = z.object({
  type: z.enum(["expense", "income"]),
  accountId: z.uuid(),
  amount: positiveMoneyInput,
  label: recurringLabel,
  payee: z.string().trim().max(140).nullish(),
  categoryId: z.uuid().nullish(),
  projectId: z.uuid().nullish(),
  projectCategoryId: z.uuid().nullish(),
  splits: z.array(splitInput).min(1).max(20).optional(),
  paymentMethodId: z.uuid().nullish(),
  note: z.string().max(1000).nullish(),
});

/** Modèle d'un virement interne récurrent (ex. épargne mensuelle vers le Livret A). */
export const recurringTransferTemplate = z
  .object({
    type: z.literal("transfer"),
    fromAccountId: z.uuid(),
    toAccountId: z.uuid(),
    amount: positiveMoneyInput,
    label: recurringLabel.default("Virement interne"),
    note: z.string().max(1000).nullish(),
  })
  .refine((t) => t.fromAccountId !== t.toAccountId, {
    message: "Choisis deux comptes différents",
    path: ["toAccountId"],
  });

export const recurringTemplateInput = z.discriminatedUnion("type", [
  recurringOperationTemplate,
  recurringTransferTemplate,
]);
export type RecurringTemplateInput = z.input<typeof recurringTemplateInput>;

const recurringRuleFields = z.object({
  rule: recurrenceRuleInput,
  startDate: isoDate,
  endDate: isoDate.nullish(),
  /** Vrai : l'échéance est validée automatiquement à sa date ; faux : elle est proposée. */
  autoPost: z.boolean().default(false),
  template: recurringTemplateInput,
});
const endAfterStart = {
  check: (r: { startDate: string; endDate?: string | null }) =>
    !r.endDate || r.endDate >= r.startDate,
  params: { message: "La date de fin doit suivre la date de début", path: ["endDate"] },
};
export const recurringRuleCreateInput = recurringRuleFields.refine(
  endAfterStart.check,
  endAfterStart.params,
);
export type RecurringRuleCreateInput = z.input<typeof recurringRuleCreateInput>;
/** Modification : remplace la règle ; seules les échéances futures non modifiées sont régénérées. */
export const recurringRuleUpdateInput = recurringRuleFields
  .extend({ id: z.uuid() })
  .refine(endAfterStart.check, endAfterStart.params);
export type RecurringRuleUpdateInput = z.input<typeof recurringRuleUpdateInput>;

export const recurringConfirmInput = z.object({
  transactionId: z.uuid(),
  /** Montant réel (positif), si différent du montant prévu. */
  amount: positiveMoneyInput.optional(),
  /** Date réelle, si différente de l'échéance. */
  date: isoDate.optional(),
});
export const recurringSkipInput = z.object({ transactionId: z.uuid() });
/**
 * Génération des échéances : jusqu'à la fin du mois suivant, ou jusqu'à la fin de `month` s'il est
 * plus loin (12 mois au plus). Entrée facultative : `recurring.sync()`.
 */
export const recurringSyncInput = z.object({ month: monthKey.optional() }).optional();
export const recurringConfirmAllInput = z.object({
  month: monthKey,
  /** Valide les échéances jusqu'à cette date incluse (défaut : aujourd'hui). */
  upToDate: isoDate.optional(),
});

// ── Compte utilisateur (RGPD) ────────────────────────────────────────────────
/** Nom affiché à l'inscription ou dans le profil. */
export const MAX_USER_NAME_LENGTH = 80;

// ── Export Excel / CSV ───────────────────────────────────────────────
export const EXPORT_FORMATS = ["xlsx", "csv"] as const;
/** Au plus 10 ans par export : borne la taille du fichier et le temps de génération. */
export const EXPORT_MAX_DAYS = 3660;

export const exportInput = z
  .object({
    format: z.enum(EXPORT_FORMATS),
    from: isoDate,
    to: isoDate,
    accountId: z.uuid().optional(),
  })
  .refine((v) => v.from >= "1900-03-01" && v.to <= "2999-12-31", {
    message: "Date hors limites",
    path: ["from"],
  })
  .refine((v) => v.from <= v.to, {
    message: "La date de début doit précéder la date de fin",
    path: ["to"],
  })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= EXPORT_MAX_DAYS, {
    message: "Période trop longue : 10 ans au plus",
    path: ["from"],
  });

// ── Import de relevés CSV ────────────────────────────────────────────
/** Lignes par import (le client découpe les gros relevés) : borne la taille de la requête. */
export const IMPORT_BATCH_MAX = 200;
/** Lignes par aperçu : tout un relevé d'un coup, pour un rapprochement un pour un sur l'ensemble. */
export const IMPORT_PREVIEW_MAX = 2000;
/** Empreinte SHA-256 (hexadécimal) de la clé d'import calculée par le client (`importKeys`). */
const importKey = z.string().regex(/^[0-9a-f]{64}$/, "Clé d'import invalide");
const importDate = isoDate.refine(
  (d) => d >= "1900-01-01" && d <= "2999-12-31",
  "Date hors limites",
);
/** Défense en profondeur : mêmes nettoyage et masquage que le client (IBAN, cartes, mandats). */
const importLabel = z
  .string()
  .max(400)
  .transform((s) => redactBankLabel(cleanLabel(s)).slice(0, 140))
  .pipe(z.string().min(1, "Libellé requis"));
const signedMoney = moneyInput.refine((v) => v !== 0n, "Montant nul");

export const importPreviewInput = z.object({
  accountId: z.uuid(),
  rows: z
    .array(z.object({ key: importKey, date: importDate, amount: signedMoney, label: importLabel }))
    .min(1)
    .max(IMPORT_PREVIEW_MAX),
});

export const IMPORT_KINDS = ["expense", "income", "refund", "transfer"] as const;

export const importCommitInput = z.object({
  accountId: z.uuid(),
  rows: z
    .array(
      z
        .object({
          key: importKey,
          date: importDate,
          amount: signedMoney,
          label: importLabel,
          kind: z.enum(IMPORT_KINDS),
          categoryId: z.uuid().nullish(),
          /** Autre compte d'un transfert (sortie si le montant est négatif, sinon entrée). */
          counterpartAccountId: z.uuid().nullish(),
          /** Échéance prévue à valider avec cette ligne au lieu de créer une opération. */
          plannedId: z.uuid().nullish(),
        })
        .refine((r) => r.kind !== "expense" || r.amount < 0n, {
          message: "Une dépense est un montant négatif",
          path: ["kind"],
        })
        .refine((r) => (r.kind !== "income" && r.kind !== "refund") || r.amount > 0n, {
          message: "Un revenu ou un remboursement est un montant positif",
          path: ["kind"],
        })
        .refine(
          (r) => (r.kind === "transfer") === Boolean(r.counterpartAccountId) || !!r.plannedId,
          {
            message: "Un transfert indique l'autre compte",
            path: ["counterpartAccountId"],
          },
        ),
    )
    .min(1)
    .max(IMPORT_BATCH_MAX),
});
