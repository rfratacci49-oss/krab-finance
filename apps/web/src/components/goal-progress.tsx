import { Badge, ProgressBar } from "@krab/ui-web";
import { GOAL_STATUS_LABELS } from "@krab/validation";
import { Archive, CalendarOff, CircleCheck, Clock, TrendingUp } from "lucide-react";
import { bpToPercent, formatBp, formatMonth, money } from "@/lib/format";
import type { Goal } from "@/lib/types";

const STATUS_STYLE = {
  reached: { tone: "income", Icon: CircleCheck },
  ahead: { tone: "primary", Icon: TrendingUp },
  behind: { tone: "warning", Icon: Clock },
  no_deadline: { tone: "neutral", Icon: CalendarOff },
  archived: { tone: "neutral", Icon: Archive },
} as const;

/** Statut d'un objectif : libellé et icône, la couleur ne porte jamais seule l'information. */
export function GoalStatusBadge({ status }: { status: Goal["status"] }) {
  const { tone, Icon } = STATUS_STYLE[status];
  return (
    <Badge tone={tone} className="gap-1">
      <Icon className="size-3.5" aria-hidden />
      {GOAL_STATUS_LABELS[status]}
    </Badge>
  );
}

/** Barre de progression d'un objectif (progressBp calculé par l'API, 10 000 = 100 %). */
export function GoalProgressBar({ goal, className }: { goal: Goal; className?: string }) {
  const tone = goal.status === "reached" ? "ok" : goal.status === "behind" ? "warning" : "neutral";
  return (
    <ProgressBar
      className={className}
      percent={bpToPercent(goal.progressBp)}
      tone={tone}
      label={`${goal.name} : ${formatBp(goal.progressBp)} de l'objectif`}
    />
  );
}

/** « Juin 2027 » → « juin 2027 » (au fil d'une phrase). */
export const monthInSentence = (month: string) => formatMonth(month).toLowerCase();

/**
 * Effort mensuel lisible : « 85,00 € par mois jusqu'en juin 2027 ».
 * `null` si l'objectif n'a pas d'échéance, n'est plus actif ou est déjà atteint.
 */
export function effortText(goal: Goal): string | null {
  if (goal.monthlyEffort == null || goal.monthlyEffort === 0n || !goal.targetDate) return null;
  return `${money(goal.monthlyEffort)} par mois jusqu'en ${monthInSentence(goal.targetDate.slice(0, 7))}`;
}
