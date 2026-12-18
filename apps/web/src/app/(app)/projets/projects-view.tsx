"use client";

import { useTRPC } from "@krab/api-client";
import { abs } from "@krab/domain";
import { Button, Card, EmptyState, Sheet, Skeleton, cn } from "@krab/ui-web";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus } from "lucide-react";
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
  const [creating, setCreating] = useState(false);
  const projects = useQuery(trpc.project.list.queryOptions({ includeArchived: showArchived }));

  return (
    <>
      <PageHeader
        title="Projets"
        description="Prévois les dépenses d'un projet ponctuel : déménagement, vacances, travaux…"
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden /> Nouveau projet
          </Button>
        }
      />
      <label className="mb-4 inline-flex items-center gap-2 text-sm text-fg-muted">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
        />
        Afficher les projets archivés
      </label>

      {projects.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : projects.error ? (
        <QueryError error={projects.error} what="les projets" onRetry={() => projects.refetch()} />
      ) : projects.data.length === 0 ? (
        <EmptyState
          title="Aucun projet"
          description="Crée un projet et liste les dépenses que tu prévois (ex. un canapé, un four…) pour suivre ce qui est payé et ce qui reste."
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden /> Nouveau projet
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.data.map((p) => (
            <li key={p.id}>
              <ProjectCard project={p} />
            </li>
          ))}
        </ul>
      )}

      <Sheet open={creating} onClose={() => setCreating(false)} title="Nouveau projet">
        {creating ? (
          <ProjectForm
            onDone={(id) => {
              setCreating(false);
              if (id) router.push(`/projets/${id}`);
            }}
          />
        ) : null}
      </Sheet>
    </>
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
        <ProjectStatusBadge status={p.status} />
      </div>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xl font-semibold tabular-nums">{money(p.spent)}</p>
          <p className="text-sm text-fg-muted tabular-nums">sur {money(p.target)} prévus</p>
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
      <p className="mt-auto flex items-center gap-1.5 text-xs text-fg-muted">
        <CalendarDays className="size-3.5" aria-hidden />
        {formatDate(p.startDate)}
        {p.endDate ? ` → ${formatDate(p.endDate)}` : " · sans date de fin"}
      </p>
      {!p.countsInMonthlyBudget ? (
        <p className="-mt-2 text-xs text-fg-muted">Hors budget mensuel</p>
      ) : null}
    </Card>
  );
}
