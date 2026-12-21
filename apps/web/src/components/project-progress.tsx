import { WARNING_THRESHOLD_BP } from "@krab/domain";
import { Badge, ProgressBar } from "@krab/ui-web";
import { PROJECT_STATUS_LABELS } from "@krab/validation";
import { bpToPercent, formatBp } from "@/lib/format";
import type { Project } from "@/lib/types";

/**
 * Statut d'un projet. Une enveloppe n'a pas de cycle de vie (à venir, en cours, terminé) : elle
 * est disponible, ou archivée.
 */
export function ProjectStatusBadge({
  project: { status, kind },
}: {
  project: Pick<Project, "status" | "kind">;
}) {
  if (kind === "envelope") {
    return status === "archived" ? (
      <Badge tone="neutral">Archivée</Badge>
    ) : (
      <Badge tone="primary">Disponible</Badge>
    );
  }
  const tone =
    status === "active"
      ? "primary"
      : status === "completed"
        ? "income"
        : status === "planned"
          ? "transfer"
          : "neutral";
  return <Badge tone={tone}>{PROJECT_STATUS_LABELS[status]}</Badge>;
}

/** Nom affiché dans les listes de choix : une enveloppe y est signalée comme telle. */
export function projectLabel(p: Pick<Project, "name" | "kind">) {
  return p.kind === "envelope" ? `${p.name} (enveloppe)` : p.name;
}

/** Avancement d'un projet (progressBp calculé par l'API, 10 000 = 100 %). */
export function ProjectProgress({ project }: { project: Project }) {
  const tone = project.overBudget
    ? "over"
    : project.progressBp >= WARNING_THRESHOLD_BP
      ? "warning"
      : "neutral";
  return (
    <ProgressBar
      percent={bpToPercent(project.progressBp)}
      tone={tone}
      label={`${project.name} : ${formatBp(project.progressBp)} du prévu dépensé`}
    />
  );
}
