/**
 * Schémas Zod partagés : mêmes règles pour les formulaires (web, mobile) et l'API.
 * Les montants sont saisis en texte (« 12,50 ») et convertis en centimes `bigint`.
 */
import { MoneyParseError, parseMoney } from "@krab/domain";
import { z } from "zod";

/** Montant saisi par l'utilisateur → centimes. */
export const moneyInput = z.union([z.string(), z.bigint()]).transform((value, ctx) => {
  if (typeof value === "bigint") return value;
  try {
    return parseMoney(value);
  } catch (e) {
    ctx.addIssue({
      code: "custom",
      message: e instanceof MoneyParseError ? "Montant invalide" : String(e),
    });
    return z.NEVER;
  }
});

export const positiveMoneyInput = moneyInput.refine((v) => v > 0n, "Le montant doit être positif");

export const isoDate = z.iso.date({ message: "Date invalide (AAAA-MM-JJ)" });
export const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mois invalide (AAAA-MM)");
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Couleur invalide");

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
