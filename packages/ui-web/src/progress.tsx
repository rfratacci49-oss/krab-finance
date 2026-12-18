import type { ReactNode } from "react";
import { cn } from "./cn";

export type ProgressTone = "ok" | "warning" | "over" | "neutral";

const tones: Record<ProgressTone, string> = {
  ok: "bg-income",
  warning: "bg-warning",
  over: "bg-expense",
  neutral: "bg-primary",
};

/**
 * Barre de progression. `percent` est une valeur d'affichage (0–100, bornée ici) ;
 * le calcul du pourcentage reste côté domaine / API.
 */
export function ProgressBar({
  percent,
  tone = "neutral",
  label,
  className,
}: {
  percent: number;
  tone?: ProgressTone;
  label: string;
  className?: string;
}) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-surface-muted dark:bg-border",
        className,
      )}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] motion-reduce:transition-none",
          tones[tone],
        )}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "primary" | "income" | "expense" | "warning" | "transfer";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        tone === "neutral" && "border-border bg-surface-muted text-fg-muted",
        tone === "primary" && "border-primary/30 bg-primary/10 text-primary",
        tone === "income" && "border-income/30 bg-income/10 text-income",
        tone === "expense" && "border-expense/30 bg-expense/10 text-expense",
        tone === "warning" && "border-warning/30 bg-warning/10 text-warning",
        tone === "transfer" && "border-transfer/30 bg-transfer/10 text-transfer",
        className,
      )}
    >
      {children}
    </span>
  );
}
