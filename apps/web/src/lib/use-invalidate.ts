"use client";

import { useTRPC } from "@krab/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

/**
 * Après toute écriture financière, les soldes, budgets, statistiques, projets, échéances
 * récurrentes et la progression des objectifs d'épargne sont recalculés côté API : on invalide
 * toutes les requêtes concernées (dont `account.forecast`, `recurring.upcoming` et `goal.list`).
 */
export function useInvalidateFinance() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        [
          trpc.transaction.pathKey(),
          trpc.account.pathKey(),
          trpc.budget.pathKey(),
          trpc.stats.pathKey(),
          trpc.project.pathKey(),
          trpc.recurring.pathKey(),
          // Progression des objectifs : calculée à partir des soldes des comptes liés.
          trpc.goal.pathKey(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [trpc, queryClient],
  );
}
