import { useTRPC } from "@krab/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

/**
 * Après toute écriture, l'API recalcule soldes, budgets et statistiques :
 * on invalide toutes les requêtes concernées (même règle que le Web).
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
          // Catégories récentes de l'ajout rapide : dérivées des dernières transactions.
          trpc.category.recent.pathKey(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [trpc, queryClient],
  );
}
