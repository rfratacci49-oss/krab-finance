"use client";

import { addMonths } from "@krab/domain";
import { cn } from "@krab/ui-web";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { currentMonth, formatMonth } from "@/lib/format";

/** Sélecteur de mois « ← Décembre 2026 → ». */
export function MonthSwitcher({
  month,
  onChange,
  className,
}: {
  month: string;
  onChange: (month: string) => void;
  className?: string;
}) {
  const isCurrent = month === currentMonth();
  const btn =
    "grid size-9 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary";
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5",
        className,
      )}
      role="group"
      aria-label="Choix du mois"
    >
      <button
        type="button"
        className={btn}
        onClick={() => onChange(addMonths(month, -1))}
        aria-label="Mois précédent"
      >
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span className="min-w-36 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {formatMonth(month)}
      </span>
      <button
        type="button"
        className={btn}
        onClick={() => onChange(addMonths(month, 1))}
        aria-label="Mois suivant"
      >
        <ChevronRight className="size-4" aria-hidden />
      </button>
      {!isCurrent ? (
        <button
          type="button"
          onClick={() => onChange(currentMonth())}
          className="ml-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary"
        >
          Aujourd&apos;hui
        </button>
      ) : null}
    </div>
  );
}
