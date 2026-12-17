"use client";

import { useTRPC } from "@krab/api-client";
import { Card, EmptyState, Skeleton, Stat } from "@krab/ui-web";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { money } from "@/lib/format";
import { PageHeader } from "./page-header";

export default function DashboardPage() {
  const trpc = useTRPC();
  const netWorth = useQuery(trpc.account.netWorth.queryOptions());
  const accounts = useQuery(trpc.account.list.queryOptions());

  return (
    <>
      <PageHeader title="Tableau de bord" description="Vue d'ensemble de tes finances." />
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Indicateurs">
        {netWorth.isPending ? (
          <Skeleton className="h-28" />
        ) : (
          <Stat label="Patrimoine total" value={money(netWorth.data?.total ?? 0n)} />
        )}
        <Stat label="Revenus du mois" value="—" hint="Disponible en phase 3" />
        <Stat label="Dépenses du mois" value="—" hint="Disponible en phase 3" />
        <Stat label="Reste à dépenser" value="—" hint="Disponible en phase 3" />
      </section>

      <section className="mt-8" aria-labelledby="accounts-title">
        <h2 id="accounts-title" className="mb-3 text-sm font-medium text-fg-muted">
          Comptes
        </h2>
        {accounts.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : accounts.data?.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.data.map((a) => (
              <Card key={a.id} className="flex items-center gap-3">
                <span
                  className="size-3 rounded-full"
                  style={{ background: a.color ?? "var(--kf-primary)" }}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.name}</p>
                </div>
                <p className="font-semibold tabular-nums">{money(a.currentBalance)}</p>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            title="Aucun compte pour l'instant"
            description="Ajoute ton compte courant et tes livrets pour voir ton patrimoine."
            action={
              <Link href="/comptes" className="text-sm font-medium text-primary hover:underline">
                Ajouter un compte
              </Link>
            }
          />
        )}
      </section>
    </>
  );
}
