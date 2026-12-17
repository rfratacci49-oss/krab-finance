"use client";

import { useTRPC } from "@krab/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

/**
 * Après toute écriture financière, les soldes, budgets, statistiques et projets sont recalculés
 * côté API : on invalide toutes les requêtes concernées.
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
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [trpc, queryClient],
  );
}
