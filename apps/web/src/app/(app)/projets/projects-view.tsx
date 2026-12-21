"use client";

import { useTRPC } from "@krab/api-client";
import type { ProjectKind } from "@krab/validation";
import { abs } from "@krab/domain";
import { Button, Card, EmptyState, Sheet, Skeleton, cn } from "@krab/ui-web";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProjectForm } from "@/components/project-form";
import { ProjectProgress, ProjectStatusBadge } from "@/components/project-progress";
import { QueryError } from "@/components/query-error";
import { formatBp, formatDate, money } from "@/lib/format";
import type { Project } from "@/lib/types";
import { PageHeader } from "../page-header";

export function ProjectsView() {
  const trpc = useTRPC();
  const router = useRouter();
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState<ProjectKind | null>(null);
  const projects = useQuery(trpc.project.list.queryOptions({ includeArchived: showArchived }));

  const dated = projects.data?.filter((p) => p.kind === "project") ?? [];
  const envelopes = projects.data?.filter((p) => p.kind === "envelope") ?? [];

  return (
    <>
      <PageHeader
        title="Projets et enveloppes"
        description="Un projet prépare un moment précis (déménagement, vacances d'été…). Une enveloppe est une réserve à utiliser n'importe quand (cadeaux, imprévus…)."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setCreating("envelope")}>
              <Wallet className="size-4" aria-hidden /> Nouvelle enveloppe
            </Button>
            <Button onClick={() => setCreating("project")}>
              <Plus className="size-4" aria-hidden /> Nouveau projet
            </Button>
          </div>
        }
      />
      <label className="mb-4 inline-flex items-center gap-2 text-sm text-fg-muted">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
        />
        Afficher les projets et enveloppes archivés
      </label>

      {projects.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : projects.error ? (
        <QueryError
          error={projects.error}
          what="les projets et enveloppes"
          onRetry={() => projects.refetch()}
        />
      ) : (
        <div className="flex flex-col gap-8">
          <KindSection
            kind="project"
            title="Projets"
            hint="Pour un moment précis, avec une date."
            items={dated}
            empty="Crée un projet et liste les dépenses que tu prévois (ex. un canapé, un four…) pour suivre ce qui est payé et ce qui reste."
            onCreate={() => setCreating("project")}
          />
          <KindSection
            kind="envelope"
            title="Enveloppes"
            hint="Des réserves sans échéance, à utiliser n'importe quand."
            items={envelopes}
            empty="Mets de côté un montant pour les cadeaux, les imprévus ou l'entretien de la voiture, et puise dedans quand tu en as besoin."
            onCreate={() => setCreating("envelope")}
          />
        </div>
      )}

      <Sheet
        open={!!creating}
        onClose={() => setCreating(null)}
        title={creating === "envelope" ? "Nouvelle enveloppe" : "Nouveau projet"}
      >
        {creating ? (
          <ProjectForm
            key={creating}
            kind={creating}
            onDone={(id) => {
              setCreating(null);
              if (id) router.push(`/projets/${id}`);
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

function KindSection({
  kind,
  title,
  hint,
  items,
  empty,
  onCreate,
}: {
  kind: ProjectKind;
  title: string;
  hint: string;
  items: Project[];
  empty: string;
  onCreate: () => void;
}) {
  const id = `section-${kind}`;
  return (
    <section aria-labelledby={id}>
      <div className="mb-3">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-fg-muted">{hint}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState
          title={kind === "envelope" ? "Aucune enveloppe" : "Aucun projet"}
          description={empty}
          action={
            <Button variant="secondary" onClick={onCreate}>
              <Plus className="size-4" aria-hidden />{" "}
              {kind === "envelope" ? "Nouvelle enveloppe" : "Nouveau projet"}
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p) => (
            <li key={p.id}>
              <ProjectCard project={p} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProjectCard({ project: p }: { project: Project }) {
  return (
    <Card
      className={cn(
        "relative flex h-full flex-col gap-4 transition hover:border-primary/50",
        p.status === "archived" && "opacity-70",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="size-3 shrink-0 rounded-full"
            style={{ background: p.color ?? "var(--kf-primary)" }}
            aria-hidden
          />
          <h2 className="truncate font-semibold">
            <Link
              href={`/projets/${p.id}`}
              className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-primary"
            >
              {p.name}
            </Link>
          </h2>
        </div>
        <ProjectStatusBadge project={p} />
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xl font-semibold tabular-nums">{money(p.spent)}</p>
          <p className="text-sm text-fg-muted tabular-nums">
            sur {money(p.target)} {p.kind === "envelope" ? "réservés" : "prévus"}
          </p>
        </div>
        <ProjectProgress project={p} />
        <div className="mt-1.5 flex justify-between text-xs text-fg-muted tabular-nums">
          <span>{formatBp(p.progressBp)}</span>
          <span className={cn(p.remaining < 0n && "font-medium text-expense")}>
            {p.remaining < 0n ? "Dépassement " : "Restant "}
            {money(abs(p.remaining))}
          </span>
        </div>
      </div>
      {p.kind === "envelope" ? (
        <p className="mt-auto flex items-center gap-1.5 text-xs text-fg-muted">
          <Wallet className="size-3.5" aria-hidden />
          Réserve disponible à tout moment
        </p>
      ) : (
        <p className="mt-auto flex items-center gap-1.5 text-xs text-fg-muted">
          <CalendarDays className="size-3.5" aria-hidden />
          {formatDate(p.startDate)}
          {p.endDate ? ` → ${formatDate(p.endDate)}` : " · sans date de fin"}
        </p>
      )}
      {p.kind === "project" && !p.countsInMonthlyBudget ? (
        <p className="-mt-2 text-xs text-fg-muted">Hors budget mensuel</p>
      ) : null}
    </Card>
  );
}
