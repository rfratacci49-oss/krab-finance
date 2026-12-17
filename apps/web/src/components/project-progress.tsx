import { WARNING_THRESHOLD_BP } from "@krab/domain";
import { Badge, ProgressBar } from "@krab/ui-web";
import { PROJECT_STATUS_LABELS } from "@krab/validation";
import { bpToPercent, formatBp } from "@/lib/format";
import type { Project } from "@/lib/types";

export function ProjectStatusBadge({ status }: { status: Project["status"] }) {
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
      label={`${project.name} : ${formatBp(project.progressBp)} du budget dépensé`}
    />
  );
}
