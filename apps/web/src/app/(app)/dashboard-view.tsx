"use client";

import { useTRPC } from "@krab/api-client";
import { percentBasisPoints, sum } from "@krab/domain";
import { Badge, Card, EmptyState, ProgressBar, Skeleton, Stat, cn } from "@krab/ui-web";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { GoalProgressBar, GoalStatusBadge, effortText } from "@/components/goal-progress";
import { MonthSwitcher } from "@/components/month-switcher";
import { ProjectProgress, ProjectStatusBadge } from "@/components/project-progress";
import { QueryError } from "@/components/query-error";
import { UpcomingOccurrences } from "@/components/upcoming-occurrences";
import { CHART_COLORS } from "@/lib/chart";
import { bpToPercent, currentMonth, formatBp, formatMonth, money } from "@/lib/format";
import type { Forecast } from "@/lib/types";
import { PageHeader } from "./page-header";

// Recharts mesure le DOM : rendu côté client uniquement.
const chartFallback = () => <Skeleton className="h-64" />;
const CategoryDonut = dynamic(() => import("@/components/charts").then((m) => m.CategoryDonut), {
  ssr: false,
  loading: chartFallback,
});
const PlannedVsActualChart = dynamic(
  () => import("@/components/charts").then((m) => m.PlannedVsActualChart),
  { ssr: false, loading: chartFallback },
);
const MonthlyLineChart = dynamic(
  () => import("@/components/charts").then((m) => m.MonthlyLineChart),
  { ssr: false, loading: chartFallback },
);
const AccountBalancesChart = dynamic(
  () => import("@/components/charts").then((m) => m.AccountBalancesChart),
  { ssr: false, loading: chartFallback },
);

function Panel({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = `panel-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)}>
      <Card className="flex h-full flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id={id} className="text-sm font-semibold">
            {title}
          </h2>
          {action}
        </div>
        {children}
      </Card>
    </section>
  );
}

const muted = (text: string) => <p className="py-8 text-center text-sm text-fg-muted">{text}</p>;

export function DashboardView() {
  const trpc = useTRPC();
  const router = useRouter();
  const [month, setMonth] = useState(currentMonth());

  const stats = useQuery(trpc.stats.month.queryOptions({ month }));
  const budget = useQuery(trpc.budget.get.queryOptions({ month }));
  const evolution = useQuery(trpc.stats.evolution.queryOptions({ endMonth: month, months: 12 }));
  const netWorth = useQuery(trpc.account.netWorth.queryOptions());
  const accounts = useQuery(trpc.account.list.queryOptions());
  const projects = useQuery(trpc.project.list.queryOptions());
  const goals = useQuery(trpc.goal.list.queryOptions({ includeArchived: false }));
  // Solde prévisionnel : fin du mois affiché, ou du mois en cours pour un mois passé.
  const forecastMonth = month < currentMonth() ? currentMonth() : month;
  const forecast = useQuery(trpc.account.forecast.queryOptions({ month: forecastMonth }));

  const s = stats.data;
  const b = budget.data;
  const expenseTotal = s ? sum(s.byCategory.map((c) => c.amount)) : 0n;
  const budgetBp = b
    ? percentBasisPoints(b.summary.variableConsumed, b.summary.variablePlanned)
    : 0n;
  const alerts = b?.lines.filter(
    (l) => (l.group === "variable" || l.group === "fixed") && l.status !== "ok",
  );
  const activeProjects = projects.data?.filter((p) => p.status === "active") ?? [];
  const noAccounts = accounts.data?.length === 0;
  // Trois premiers objectifs en cours, dans l'ordre de priorité (déjà trié par l'API).
  const topGoals = goals.data?.goals.filter((g) => g.state === "active").slice(0, 3) ?? [];

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        description="Vue d'ensemble de tes finances."
        action={<MonthSwitcher month={month} onChange={setMonth} />}
      />

      {noAccounts ? (
        <EmptyState
          title="Bienvenue sur Krab Finance"
          description="Commence par ajouter ton compte courant et tes livrets : ton tableau de bord se remplira au fil de tes saisies."
          action={
            <Link href="/comptes" className="text-sm font-medium text-primary hover:underline">
              Ajouter un compte
            </Link>
          }
        />
      ) : null}

      <section
        className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-4", noAccounts && "mt-6")}
        aria-label="Indicateurs du mois"
      >
        {netWorth.isPending ? (
          <Skeleton className="h-28" />
        ) : netWorth.error ? (
          <QueryError
            error={netWorth.error}
            what="le patrimoine"
            onRetry={() => netWorth.refetch()}
          />
        ) : (
          <NetWorthCard
            total={netWorth.data?.total ?? 0n}
            forecast={forecast.data}
            month={forecastMonth}
          />
        )}
        {stats.error ? (
          <QueryError
            className="sm:col-span-1 lg:col-span-3"
            error={stats.error}
            what="les statistiques du mois"
            onRetry={() => stats.refetch()}
          />
        ) : s ? (
          <>
            <Stat label="Revenus du mois" value={money(s.income)} tone="income" />
            <Stat
              label="Dépenses du mois"
              value={money(s.expense)}
              tone="expense"
              hint="Remboursements déduits"
            />
            <Stat
              label="Capacité d'épargne"
              value={money(s.savingsCapacity)}
              tone={s.savingsCapacity < 0n ? "expense" : undefined}
              hint={`Épargne transférée : ${money(s.savings)}`}
            />
          </>
        ) : (
          <>
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </>
        )}
      </section>

      <UpcomingOccurrences month={month} summary className="mt-4" />

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel
          title="Budget du mois"
          action={
            <Link
              href={`/budgets?month=${month}`}
              className="text-xs font-medium text-primary hover:underline"
            >
              Voir le budget
            </Link>
          }
        >
          {budget.isPending ? (
            <Skeleton className="h-32" />
          ) : budget.error ? (
            <QueryError error={budget.error} what="le budget" onRetry={() => budget.refetch()} />
          ) : !b ? (
            <div className="flex flex-col items-start gap-2 text-sm text-fg-muted">
              <p>Aucun budget pour ce mois.</p>
              <Link
                href={`/budgets?month=${month}`}
                className="font-medium text-primary hover:underline"
              >
                Préparer le budget
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <div className="flex items-baseline justify-between">
                  <p className="text-2xl font-semibold tabular-nums">
                    {money(b.summary.leftToSpend)}
                  </p>
                  <p className="text-xs text-fg-muted">reste à dépenser</p>
                </div>
                <ProgressBar
                  className="mt-2"
                  percent={bpToPercent(budgetBp)}
                  tone={b.summary.variableConsumed > b.summary.variablePlanned ? "over" : "ok"}
                  label={`Postes variables consommés à ${formatBp(budgetBp)}`}
                />
                <p className="mt-1.5 text-xs text-fg-muted tabular-nums">
                  {money(b.summary.variableConsumed)} consommés sur{" "}
                  {money(b.summary.variablePlanned)} · {formatBp(budgetBp)}
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-fg-muted">Reste à vivre</dt>
                  <dd className="font-medium tabular-nums">{money(b.summary.resteAVivre)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-fg-muted">Hors budget</dt>
                  <dd className="font-medium tabular-nums">{money(b.summary.unbudgeted)}</dd>
                </div>
              </dl>
              {alerts?.length ? (
                <ul
                  className="flex flex-col gap-1.5 border-t border-border pt-3"
                  aria-label="Alertes"
                >
                  {alerts.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate">{l.name}</span>
                      <Badge tone={l.status === "over" ? "expense" : "warning"}>
                        {l.status === "over" ? "Dépassé" : formatBp(l.consumedBp)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Panel>

        <Panel title="Dépenses par catégorie" className="lg:col-span-2">
          {stats.error ? (
            <QueryError
              error={stats.error}
              what="les dépenses par catégorie"
              onRetry={() => stats.refetch()}
            />
          ) : !s ? (
            <Skeleton className="h-64" />
          ) : s.byCategory.length === 0 ? (
            muted("Aucune dépense ce mois-ci.")
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <CategoryDonut
                data={s.byCategory}
                onSelect={(id) =>
                  id && router.push(`/transactions?month=${month}&categoryId=${id}`)
                }
              />
              <ul className="flex flex-col gap-1 text-sm">
                {s.byCategory.map((c) => {
                  const bp = percentBasisPoints(c.amount, expenseTotal);
                  const content = (
                    <>
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: c.color }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <span className="text-xs text-fg-muted tabular-nums">{formatBp(bp)}</span>
                      <span className="w-24 text-right font-medium tabular-nums">
                        {money(c.amount)}
                      </span>
                    </>
                  );
                  return (
                    <li key={c.categoryId ?? "none"}>
                      {c.categoryId ? (
                        <Link
                          href={`/transactions?month=${month}&categoryId=${c.categoryId}`}
                          className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          {content}
                        </Link>
                      ) : (
                        <div className="flex items-center gap-2 px-2 py-1.5">{content}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Prévu et réel par poste">
          {budget.isPending ? (
            <Skeleton className="h-64" />
          ) : budget.error ? (
            <QueryError
              error={budget.error}
              what="les postes du budget"
              onRetry={() => budget.refetch()}
            />
          ) : !b || b.lines.filter((l) => l.group !== "income").length === 0 ? (
            muted("Aucun poste de dépense pour ce mois.")
          ) : (
            <PlannedVsActualChart
              data={b.lines
                .filter((l) => l.group !== "income")
                .map((l) => ({ name: l.name, planned: l.available, consumed: l.consumed }))}
            />
          )}
        </Panel>
        <Panel title="Revenus, dépenses et épargne sur 12 mois">
          {evolution.isPending ? (
            <Skeleton className="h-64" />
          ) : evolution.error ? (
            <QueryError
              error={evolution.error}
              what="l'évolution"
              onRetry={() => evolution.refetch()}
            />
          ) : (
            <MonthlyLineChart
              label="Évolution mensuelle des revenus, dépenses et de l'épargne"
              data={evolution.data}
              series={[
                { key: "income", label: "Revenus", color: CHART_COLORS.income },
                { key: "expense", label: "Dépenses", color: CHART_COLORS.expense },
                { key: "savings", label: "Épargne", color: CHART_COLORS.transfer },
              ]}
            />
          )}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Évolution du patrimoine">
          {evolution.isPending ? (
            <Skeleton className="h-64" />
          ) : evolution.error ? (
            <QueryError
              error={evolution.error}
              what="l'évolution du patrimoine"
              onRetry={() => evolution.refetch()}
            />
          ) : (
            <MonthlyLineChart
              label="Patrimoine en fin de mois sur 12 mois"
              data={evolution.data}
              series={[{ key: "netWorth", label: "Patrimoine", color: CHART_COLORS.primary }]}
              height={220}
            />
          )}
        </Panel>
        <Panel
          title="Soldes par compte"
          action={
            <Link href="/comptes" className="text-xs font-medium text-primary hover:underline">
              Gérer les comptes
            </Link>
          }
        >
          {accounts.isPending ? (
            <Skeleton className="h-40" />
          ) : accounts.error ? (
            <QueryError
              error={accounts.error}
              what="les soldes des comptes"
              onRetry={() => accounts.refetch()}
            />
          ) : accounts.data.length ? (
            <AccountBalancesChart
              data={accounts.data.map((a) => ({
                name: a.name,
                color: a.color,
                balance: a.currentBalance,
              }))}
            />
          ) : (
            muted("Aucun compte.")
          )}
        </Panel>
      </div>

      <section className="mt-6" aria-labelledby="goals-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="goals-title" className="text-sm font-semibold">
            Objectifs
          </h2>
          <Link href="/objectifs" className="text-xs font-medium text-primary hover:underline">
            Tous les objectifs
          </Link>
        </div>
        {goals.isPending ? (
          <Skeleton className="h-24" />
        ) : goals.error ? (
          <QueryError error={goals.error} what="les objectifs" onRetry={() => goals.refetch()} />
        ) : topGoals.length === 0 ? (
          <Card className="text-sm text-fg-muted">
            Aucun objectif en cours.{" "}
            <Link href="/objectifs" className="font-medium text-primary hover:underline">
              Créer un objectif
            </Link>
          </Card>
        ) : (
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topGoals.map((g) => {
              const effort = effortText(g);
              return (
                <li key={g.id}>
                  <Link
                    href="/objectifs"
                    className="block h-full rounded-xl border border-border bg-surface p-4 transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="truncate font-medium">{g.name}</p>
                      <GoalStatusBadge status={g.status} />
                    </div>
                    <GoalProgressBar goal={g} />
                    <p className="mt-1.5 text-xs text-fg-muted tabular-nums">
                      {money(g.saved)} sur {money(g.targetAmount)} · {formatBp(g.progressBp)}
                    </p>
                    {effort ? <p className="mt-0.5 text-xs text-fg-muted">{effort}</p> : null}
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="mt-6" aria-labelledby="projects-title">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="projects-title" className="text-sm font-semibold">
            Projets en cours et enveloppes
          </h2>
          <Link href="/projets" className="text-xs font-medium text-primary hover:underline">
            Tout voir
          </Link>
        </div>
        {projects.isPending ? (
          <Skeleton className="h-24" />
        ) : projects.error ? (
          <QueryError
            error={projects.error}
            what="les projets et enveloppes"
            onRetry={() => projects.refetch()}
          />
        ) : activeProjects.length === 0 ? (
          <Card className="text-sm text-fg-muted">
            Aucun projet en cours ni enveloppe.{" "}
            <Link href="/projets" className="font-medium text-primary hover:underline">
              Créer un projet ou une enveloppe
            </Link>
          </Card>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeProjects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/projets/${p.id}`}
                  className="block rounded-xl border border-border bg-surface p-4 transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="truncate font-medium">{p.name}</p>
                    <ProjectStatusBadge project={p} />
                  </div>
                  <ProjectProgress project={p} />
                  <p className="mt-1.5 text-xs text-fg-muted tabular-nums">
                    {money(p.spent)} sur {money(p.target)} · {formatBp(p.progressBp)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Patrimoine réel du jour et, s'il y a des échéances prévues, solde prévisionnel de fin de mois (R6). */
function NetWorthCard({
  total,
  forecast,
  month,
}: {
  total: bigint;
  forecast: Forecast | undefined;
  month: string;
}) {
  const planned = forecast ? forecast.total.plannedTotal !== 0n : false;
  return (
    <Card>
      <p className="text-sm text-fg-muted">Patrimoine total</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{money(total)}</p>
      <p className="mt-1 text-xs text-fg-muted">Aujourd&apos;hui, tous comptes inclus</p>
      {forecast && planned ? (
        <div className="mt-3 border-t border-border pt-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
            <span className="text-fg-muted">Prévu fin {formatMonth(month).toLowerCase()}</span>
            <span className="font-semibold tabular-nums">
              {money(forecast.total.forecastBalance)}
            </span>
          </p>
          <p className="text-xs text-fg-muted">Inclut les échéances prévues du mois.</p>
        </div>
      ) : forecast ? (
        <p className="mt-3 border-t border-border pt-2 text-xs text-fg-muted">
          Aucune échéance prévue d&apos;ici la fin du mois.
        </p>
      ) : null}
    </Card>
  );
}
