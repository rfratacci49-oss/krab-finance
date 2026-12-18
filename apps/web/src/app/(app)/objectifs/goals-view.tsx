"use client";

import { useTRPC } from "@krab/api-client";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Sheet,
  Skeleton,
  cn,
  useToast,
} from "@krab/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CircleCheck,
  FolderKanban,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GoalForm } from "@/components/goal-form";
import {
  GoalProgressBar,
  GoalStatusBadge,
  effortText,
  monthInSentence,
} from "@/components/goal-progress";
import { GoalRecurringDialog } from "@/components/goal-recurring-dialog";
import { QueryError } from "@/components/query-error";
import { errorMessage } from "@/lib/errors";
import { currentMonth, formatBp, money } from "@/lib/format";
import type { Goal, GoalAccount, GoalList } from "@/lib/types";
import { PageHeader } from "../page-header";

type Direction = "up" | "down";

/** Peut-on proposer un virement mensuel (G8) ? Mêmes conditions que `goal.suggestRecurring`. */
const canSchedule = (g: Goal) =>
  g.state === "active" &&
  g.source === "account" &&
  !g.accountUnavailable &&
  g.monthlyEffort != null &&
  g.monthlyEffort > 0n &&
  !!g.targetDate &&
  g.targetDate.slice(0, 7) > currentMonth();

export function GoalsView() {
  const trpc = useTRPC();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  const [toDelete, setToDelete] = useState<Goal | null>(null);
  const [toSchedule, setToSchedule] = useState<Goal | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // Après un déplacement, le focus revient sur la flèche utilisée (ou l'autre en bout de liste).
  const pendingFocus = useRef<{ id: string; dir: Direction } | null>(null);

  const listInput = { includeArchived: showArchived };
  const goals = useQuery(trpc.goal.list.queryOptions(listInput));
  const invalidateGoals = () => queryClient.invalidateQueries({ queryKey: trpc.goal.pathKey() });
  const onError = (e: unknown) => toast({ message: errorMessage(e), tone: "error" });

  const reorder = useMutation(
    trpc.goal.reorder.mutationOptions({
      onSuccess: async (data: GoalList) => {
        // La réponse a la forme de `goal.list({ includeArchived: true })` : affichage immédiat.
        queryClient.setQueryData(
          trpc.goal.list.queryKey(listInput),
          showArchived
            ? data
            : { ...data, goals: data.goals.filter((g) => g.state !== "archived") },
        );
        await invalidateGoals();
      },
      onError,
    }),
  );
  const complete = useMutation(
    trpc.goal.complete.mutationOptions({
      onSuccess: async (g, vars) => {
        await invalidateGoals();
        toast({
          message: vars.completed === false ? `« ${g.name} » rouvert` : `« ${g.name} » terminé`,
          tone: "success",
          action: {
            label: "Annuler",
            onClick: () => complete.mutate({ id: g.id, completed: vars.completed === false }),
          },
          duration: 10_000,
        });
      },
      onError,
    }),
  );
  const archive = useMutation(
    trpc.goal.archive.mutationOptions({
      onSuccess: async (g, vars) => {
        await invalidateGoals();
        toast({
          message: vars.archived === false ? `« ${g.name} » restauré` : `« ${g.name} » archivé`,
          tone: "success",
          action: {
            label: "Annuler",
            onClick: () => archive.mutate({ id: g.id, archived: vars.archived === false }),
          },
          duration: 10_000,
        });
      },
      onError,
    }),
  );
  const remove = useMutation(
    trpc.goal.delete.mutationOptions({
      onSuccess: async () => {
        const name = toDelete?.name ?? "";
        setToDelete(null);
        await invalidateGoals();
        toast({ message: `Objectif « ${name} » supprimé`, tone: "success" });
      },
      onError,
    }),
  );

  const list = goals.data?.goals ?? [];

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || reorder.isPending) return;
    pendingFocus.current = null;
    const find = (dir: Direction) =>
      document.querySelector<HTMLButtonElement>(`[data-move="${target.id}:${dir}"]`);
    const button = find(target.dir);
    (button && button.getAttribute("aria-disabled") !== "true"
      ? button
      : find(target.dir === "up" ? "down" : "up")
    )?.focus();
  }, [goals.data, reorder.isPending]);

  function move(index: number, dir: Direction) {
    const to = dir === "up" ? index - 1 : index + 1;
    if (reorder.isPending || to < 0 || to >= list.length) return;
    const ids = list.map((g) => g.id);
    [ids[index], ids[to]] = [ids[to]!, ids[index]!];
    const goal = list[index]!;
    pendingFocus.current = { id: goal.id, dir };
    setAnnouncement(`« ${goal.name} » passe en priorité ${to + 1}.`);
    reorder.mutate({ ids });
  }

  const newButton = (
    <Button onClick={() => setEditing("new")}>
      <Plus className="size-4" aria-hidden /> Nouvel objectif
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Objectifs"
        description="Ce que tu mets de côté, et pour quoi."
        action={newButton}
      />
      <label className="mb-4 inline-flex items-center gap-2 text-sm text-fg-muted">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
        />
        Afficher les objectifs archivés
      </label>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {goals.isPending ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-16" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-60" />
            <Skeleton className="h-60" />
          </div>
        </div>
      ) : goals.error ? (
        <QueryError error={goals.error} what="les objectifs" onRetry={() => goals.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title="Aucun objectif"
          description="Fixe-toi un objectif d'épargne (voyage, épargne de précaution, apport…) : Krab suit ta progression à partir du solde de ton livret."
          action={newButton}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {goals.data.accounts.length ? <AccountsSummary accounts={goals.data.accounts} /> : null}
          <section aria-labelledby="goals-order-title">
            <h2 id="goals-order-title" className="text-sm font-semibold">
              Ordre de priorité
            </h2>
            <p className="mt-1 mb-3 flex items-start gap-1.5 text-sm text-fg-muted">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              Le solde d&apos;un livret remplit d&apos;abord l&apos;objectif le plus haut, puis le
              suivant. Utilise les flèches pour changer l&apos;ordre.
            </p>
            <ol className="grid gap-4 lg:grid-cols-2" aria-label="Objectifs par priorité">
              {list.map((g, i) => (
                <li key={g.id}>
                  <GoalCard
                    goal={g}
                    position={i + 1}
                    isFirst={i === 0}
                    isLast={i === list.length - 1}
                    onMove={(dir) => move(i, dir)}
                    onEdit={() => setEditing(g)}
                    onSchedule={() => setToSchedule(g)}
                    onComplete={() =>
                      complete.mutate({ id: g.id, completed: g.state !== "completed" })
                    }
                    onArchive={() => archive.mutate({ id: g.id, archived: g.state !== "archived" })}
                    onDelete={() => setToDelete(g)}
                  />
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nouvel objectif" : "Modifier l'objectif"}
      >
        {editing ? (
          <GoalForm
            key={editing === "new" ? "new" : editing.id}
            goal={editing === "new" ? undefined : editing}
            onDone={() => setEditing(null)}
          />
        ) : null}
      </Sheet>

      <GoalRecurringDialog goal={toSchedule} onClose={() => setToSchedule(null)} />

      <ConfirmDialog
        open={toDelete !== null}
        title={`Supprimer « ${toDelete?.name ?? ""} » ?`}
        description="L'objectif disparaît. Tes comptes et tes opérations ne changent pas ; sa part du solde revient aux objectifs suivants."
        confirmLabel="Supprimer"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate({ id: toDelete.id })}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}

/** « Livret A : 3 000 € dont 2 400 € affectés, 600 € libres ». */
function AccountsSummary({ accounts }: { accounts: readonly GoalAccount[] }) {
  return (
    <section aria-labelledby="goals-accounts-title">
      <Card className="flex flex-col gap-2 py-4">
        <h2 id="goals-accounts-title" className="text-sm font-semibold">
          Répartition par compte
        </h2>
        <ul className="flex flex-col gap-1.5 text-sm">
          {accounts.map((a) => (
            <li key={a.accountId} className="flex items-start gap-2">
              <Wallet className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
              <span>
                <span className="font-medium">{a.name}</span> :{" "}
                <span className="tabular-nums">{money(a.balance)}</span> dont{" "}
                <span className="tabular-nums">{money(a.allocated)}</span> affectés,{" "}
                <span className="font-medium tabular-nums">{money(a.unallocated)}</span> libres
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

const iconBtn =
  "grid size-11 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent md:size-9";

function GoalCard({
  goal: g,
  position,
  isFirst,
  isLast,
  onMove,
  onEdit,
  onSchedule,
  onComplete,
  onArchive,
  onDelete,
}: {
  goal: Goal;
  position: number;
  isFirst: boolean;
  isLast: boolean;
  onMove: (dir: Direction) => void;
  onEdit: () => void;
  onSchedule: () => void;
  onComplete: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const effort = effortText(g);
  const titleId = `goal-${g.id}`;
  const showForecast =
    g.state === "active" && g.forecastSaved != null && g.forecastSaved !== g.saved;

  return (
    <Card
      className={cn("flex h-full flex-col gap-4", g.state === "archived" && "opacity-75")}
      aria-labelledby={titleId}
      role="group"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-surface-muted text-sm font-semibold tabular-nums"
            style={g.color ? { borderColor: g.color } : undefined}
          >
            <span className="sr-only">Priorité </span>
            {position}
          </span>
          <div className="min-w-0">
            <h3 id={titleId} className="truncate font-semibold">
              {g.name}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-fg-muted">
              {g.source === "account" ? (
                <>
                  <Wallet className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">
                    Compte lié : {g.accountName ?? "compte indisponible"}
                  </span>
                </>
              ) : (
                "Montant saisi à la main"
              )}
            </p>
          </div>
        </div>
        <GoalStatusBadge status={g.status} />
      </div>

      <div>
        <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
          <span className="text-xl font-semibold">{money(g.saved)}</span>{" "}
          <span className="text-sm text-fg-muted">sur {money(g.targetAmount)}</span>
        </p>
        <GoalProgressBar goal={g} className="mt-2" />
        <div className="mt-1.5 flex justify-between gap-2 text-xs text-fg-muted tabular-nums">
          <span>{formatBp(g.progressBp)}</span>
          <span>Reste {money(g.remaining)}</span>
        </div>
      </div>

      <ul className="flex flex-col gap-1.5 text-sm">
        {g.accountUnavailable ? (
          <li className="flex items-start gap-1.5 text-warning">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            Le compte lié est archivé ou supprimé : choisis un autre compte.
          </li>
        ) : null}
        {g.state === "active" && g.status === "reached" ? (
          <li className="flex items-start gap-1.5 text-fg-muted">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Cible couverte. Termine l&apos;objectif pour libérer sa part au profit des suivants.
          </li>
        ) : null}
        {g.state === "completed" ? (
          <li className="flex items-start gap-1.5 text-fg-muted">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Terminé : sa part du solde revient aux objectifs suivants.
          </li>
        ) : null}
        {effort ? (
          <li className="flex items-start gap-1.5">
            <CalendarClock className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
            <span>
              <span className="font-medium tabular-nums">{effort}</span>
            </span>
          </li>
        ) : g.state === "active" && !g.targetDate && g.status !== "reached" ? (
          <li className="flex items-start gap-1.5 text-fg-muted">
            <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
            Sans date cible : pas d&apos;effort mensuel calculé.
          </li>
        ) : null}
        {g.estimatedMonth ? (
          <li className="text-fg-muted">
            Atteinte estimée en {monthInSentence(g.estimatedMonth)}, au rythme de ton épargne
            récente.
          </li>
        ) : null}
        {showForecast ? (
          <li className="text-fg-muted tabular-nums">
            Fin du mois, avec les opérations prévues : {money(g.forecastSaved!)}
          </li>
        ) : null}
        {g.projectName ? (
          <li className="flex items-center gap-1.5 text-fg-muted">
            <FolderKanban className="size-4 shrink-0" aria-hidden />
            <span className="truncate">Projet : {g.projectName}</span>
          </li>
        ) : null}
      </ul>

      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {canSchedule(g) ? (
          <Button variant="secondary" className="h-9 px-3" onClick={onSchedule}>
            <CalendarClock className="size-4" aria-hidden /> Programmer un virement mensuel
          </Button>
        ) : null}
        <div className="-mr-2 ml-auto flex items-center gap-0.5">
          <button
            type="button"
            className={iconBtn}
            data-move={`${g.id}:up`}
            aria-disabled={isFirst || undefined}
            onClick={() => !isFirst && onMove("up")}
            aria-label={`Monter ${g.name}`}
            title="Monter (plus prioritaire)"
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconBtn}
            data-move={`${g.id}:down`}
            aria-disabled={isLast || undefined}
            onClick={() => !isLast && onMove("down")}
            aria-label={`Descendre ${g.name}`}
            title="Descendre (moins prioritaire)"
          >
            <ArrowDown className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className={iconBtn}
            onClick={onEdit}
            aria-label={`Modifier ${g.name}`}
            title="Modifier"
          >
            <Pencil className="size-4" aria-hidden />
          </button>
          {g.state !== "archived" ? (
            <button
              type="button"
              className={iconBtn}
              onClick={onComplete}
              aria-label={g.state === "completed" ? `Rouvrir ${g.name}` : `Terminer ${g.name}`}
              title={g.state === "completed" ? "Rouvrir" : "Terminer"}
            >
              {g.state === "completed" ? (
                <RotateCcw className="size-4" aria-hidden />
              ) : (
                <CircleCheck className="size-4" aria-hidden />
              )}
            </button>
          ) : null}
          <button
            type="button"
            className={iconBtn}
            onClick={onArchive}
            aria-label={g.state === "archived" ? `Restaurer ${g.name}` : `Archiver ${g.name}`}
            title={g.state === "archived" ? "Restaurer" : "Archiver"}
          >
            {g.state === "archived" ? (
              <ArchiveRestore className="size-4" aria-hidden />
            ) : (
              <Archive className="size-4" aria-hidden />
            )}
          </button>
          <button
            type="button"
            className={cn(iconBtn, "hover:text-danger")}
            onClick={onDelete}
            aria-label={`Supprimer ${g.name}`}
            title="Supprimer"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </Card>
  );
}
