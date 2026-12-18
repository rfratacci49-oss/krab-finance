/**
 * Objectifs d'épargne (règles G1 à G8, docs/specs/fonctionnelles.md). Fonctions pures, montants en
 * centimes `bigint`. La progression n'est jamais stockée : elle est recalculée à chaque lecture.
 *
 * Source de la progression (une seule, jamais les deux) :
 * - **compte lié** : le solde réel du compte (positif) est réparti entre les objectifs actifs liés
 *   à ce compte, par ordre de priorité ; chaque objectif reçoit au plus sa cible, le reste passe au
 *   suivant. Un même euro n'est jamais attribué à deux objectifs (Σ parts ≤ solde) ;
 * - **montant saisi** (`manualAmount`) : sans compte lié, montant « déjà mis de côté » déclaré.
 */
import { type Cents, divideRoundHalfEven, percentBasisPoints } from "./money";
import { type IsoDate, type MonthKey, addMonths, monthKeyOf, monthsBetween } from "./period";
import { daysBetween } from "./recurrence";

export type GoalState = "active" | "completed" | "archived";
/**
 * `reached` : atteint (ou marqué terminé) ; `ahead` : au moins au niveau de la progression linéaire
 * attendue entre la création et l'échéance ; `behind` : en dessous, ou échéance dépassée ;
 * `no_deadline` : pas de date cible ; `archived` : archivé (hors répartition).
 */
export type GoalStatus = "reached" | "ahead" | "behind" | "no_deadline" | "archived";

/** Fenêtre de l'épargne moyenne servant à estimer la date d'atteinte (mois complets). */
export const SAVINGS_WINDOW_MONTHS = 3;
/** Au-delà de cet horizon (100 ans), pas d'estimation. */
export const MAX_ESTIMATE_MONTHS = 1200;

/** Division entière arrondie au supérieur (a ≥ 0, b > 0). */
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new RangeError("Diviseur strictement positif requis");
  if (a <= 0n) return 0n;
  return (a + b - 1n) / b;
}

/**
 * Répartit un solde entre des cibles rangées par priorité (la première est remplie d'abord).
 * Solde négatif → 0. Garanties : chaque part ∈ [0, cible], Σ parts ≤ max(solde, 0),
 * une part n'est non nulle que si toutes les précédentes sont pleines.
 */
export function allocateByPriority(balance: Cents, targets: readonly Cents[]): Cents[] {
  let pool = balance > 0n ? balance : 0n;
  return targets.map((target) => {
    const cap = target > 0n ? target : 0n;
    const share = pool < cap ? pool : cap;
    pool -= share;
    return share;
  });
}

/**
 * Nombre de versements mensuels restants : mois entre le mois courant et celui de l'échéance
 * (le versement du mois courant est supposé déjà fait ou inclus dans le solde), au moins 1.
 */
export function monthsLeft(today: IsoDate, targetDate: IsoDate): number {
  return Math.max(1, monthsBetween(monthKeyOf(today), monthKeyOf(targetDate)));
}

/** Effort mensuel = (cible − atteint) / mois restants, arrondi au centime supérieur. Null sans échéance. */
export function monthlyEffort(
  target: Cents,
  saved: Cents,
  targetDate: IsoDate | null,
  today: IsoDate,
): Cents | null {
  if (!targetDate) return null;
  return ceilDiv(target - saved, BigInt(monthsLeft(today, targetDate)));
}

/**
 * Statut d'un objectif actif. Progression attendue linéaire de `startDate` (création) à
 * `targetDate` : en avance si atteint × durée ≥ cible × écoulé (calcul entier, sans arrondi).
 */
export function goalStatus(args: {
  target: Cents;
  saved: Cents;
  startDate: IsoDate;
  targetDate: IsoDate | null;
  today: IsoDate;
  /** Mois estimé d'atteinte au rythme actuel : s'il dépasse la date cible, l'objectif est en retard. */
  estimatedMonth?: MonthKey | null;
}): Exclude<GoalStatus, "archived"> {
  const { target, saved, startDate, targetDate, today, estimatedMonth } = args;
  if (saved >= target) return "reached";
  if (!targetDate) return "no_deadline";
  if (today > targetDate) return "behind";
  if (estimatedMonth && estimatedMonth > targetDate.slice(0, 7)) return "behind";
  const total = daysBetween(startDate, targetDate);
  if (total <= 0) return "behind";
  const elapsed = Math.max(0, daysBetween(startDate, today));
  return saved * BigInt(total) >= target * BigInt(elapsed) ? "ahead" : "behind";
}

/**
 * Mois estimé d'atteinte : il manque `missing` sur le compte (cibles des objectifs prioritaires
 * comprises) et l'on a épargné `savedOverWindow` en `windowMonths` mois. Null si rien ne manque,
 * si l'épargne est nulle ou négative, ou au-delà de `MAX_ESTIMATE_MONTHS`.
 */
export function estimateReachMonth(
  missing: Cents,
  savedOverWindow: Cents,
  today: IsoDate,
  windowMonths = SAVINGS_WINDOW_MONTHS,
): MonthKey | null {
  if (missing <= 0n || savedOverWindow <= 0n) return null;
  const months = ceilDiv(missing * BigInt(windowMonths), savedOverWindow);
  if (months > BigInt(MAX_ESTIMATE_MONTHS)) return null;
  return addMonths(monthKeyOf(today), Number(months));
}

export interface GoalFigures {
  id: string;
  targetAmount: Cents;
  targetDate: IsoDate | null;
  /** Date de création (Paris) : début de la progression linéaire attendue. */
  startDate: IsoDate;
  accountId: string | null;
  manualAmount: Cents | null;
  /** Ordre de remplissage (croissant) ; égalité départagée par l'ordre du tableau. */
  priority: number;
  state: GoalState;
}

export interface AccountFunding {
  /** Solde réel ; null si le compte est archivé ou supprimé (il ne finance plus rien). */
  balance: Cents | null;
  /** Solde prévisionnel fin de mois (R6), ou null. */
  forecastBalance: Cents | null;
  /** Transferts nets reçus sur les `SAVINGS_WINDOW_MONTHS` derniers mois complets. */
  savedOverWindow: Cents;
}

export interface GoalProgress {
  source: "account" | "manual";
  /** Montant atteint : part du solde du compte, ou montant saisi. */
  saved: Cents;
  remaining: Cents;
  /** Avancement en points de base (10 000 = 100 %). */
  progressBp: bigint;
  monthlyEffort: Cents | null;
  status: GoalStatus;
  estimatedMonth: MonthKey | null;
  /** Épargne mensuelle moyenne vers le compte (arrondi bancaire), null sans compte. */
  averageMonthlySavings: Cents | null;
  /** Part du solde prévisionnel fin de mois, même répartition ; null sans compte ou sans prévision. */
  forecastSaved: Cents | null;
  /** Compte lié archivé ou supprimé : progression nulle tant qu'un autre compte n'est pas choisi. */
  accountUnavailable: boolean;
}

const byPriority = <T extends { priority: number }>(items: readonly T[]) =>
  items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.priority - b.item.priority || a.index - b.index)
    .map((x) => x.item);

/**
 * Progression de tous les objectifs d'un utilisateur. Seuls les objectifs **actifs** liés à un
 * compte se partagent son solde ; terminés et archivés n'y prennent pas part (un objectif terminé
 * est affiché atteint, un archivé à 0).
 */
export function computeGoals(
  goals: readonly GoalFigures[],
  accounts: ReadonlyMap<string, AccountFunding>,
  today: IsoDate,
): Map<string, GoalProgress> {
  const out = new Map<string, GoalProgress>();
  const ordered = byPriority(goals);
  const active = ordered.filter((g) => g.state === "active" && g.accountId);
  const linkedIds = [...new Set(active.map((g) => g.accountId!))];
  const shares = new Map<string, { saved: Cents; forecast: Cents | null; cumulative: Cents }>();
  for (const accountId of linkedIds) {
    const funding = accounts.get(accountId);
    const group = active.filter((g) => g.accountId === accountId);
    const targets = group.map((g) => g.targetAmount);
    const saved = allocateByPriority(funding?.balance ?? 0n, targets);
    const forecast =
      funding?.forecastBalance != null
        ? allocateByPriority(funding.forecastBalance, targets)
        : null;
    let cumulative = 0n;
    group.forEach((g, i) => {
      cumulative += g.targetAmount;
      shares.set(g.id, { saved: saved[i]!, forecast: forecast?.[i] ?? null, cumulative });
    });
  }

  for (const g of ordered) {
    const funding = g.accountId ? accounts.get(g.accountId) : undefined;
    const source = g.accountId ? "account" : "manual";
    const accountUnavailable = !!g.accountId && funding?.balance == null;
    const average =
      g.accountId && funding && !accountUnavailable
        ? divideRoundHalfEven(funding.savedOverWindow, BigInt(SAVINGS_WINDOW_MONTHS))
        : null;
    const base = { source, accountUnavailable, averageMonthlySavings: average } as const;

    if (g.state !== "active") {
      const saved = g.state === "completed" ? g.targetAmount : 0n;
      out.set(g.id, {
        ...base,
        saved,
        remaining: g.targetAmount - saved,
        progressBp: percentBasisPoints(saved, g.targetAmount),
        monthlyEffort: null,
        status: g.state === "completed" ? "reached" : "archived",
        estimatedMonth: null,
        forecastSaved: null,
      });
      continue;
    }

    const share = shares.get(g.id);
    const saved = g.accountId ? (share?.saved ?? 0n) : (g.manualAmount ?? 0n);
    const remaining = g.targetAmount > saved ? g.targetAmount - saved : 0n;
    let estimatedMonth: MonthKey | null = null;
    if (share && funding && !accountUnavailable && remaining > 0n) {
      const pool = funding.balance! > 0n ? funding.balance! : 0n;
      estimatedMonth = estimateReachMonth(share.cumulative - pool, funding.savedOverWindow, today);
    }
    out.set(g.id, {
      ...base,
      saved,
      remaining,
      progressBp: percentBasisPoints(saved, g.targetAmount),
      monthlyEffort: monthlyEffort(g.targetAmount, saved, g.targetDate, today),
      status: goalStatus({
        target: g.targetAmount,
        saved,
        startDate: g.startDate,
        targetDate: g.targetDate,
        today,
        estimatedMonth,
      }),
      estimatedMonth,
      forecastSaved: accountUnavailable ? null : (share?.forecast ?? null),
    });
  }
  return out;
}
