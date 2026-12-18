"use client";

import { useTRPC } from "@krab/api-client";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { useInvalidateFinance } from "./use-invalidate";

/**
 * Génère les échéances récurrentes (et valide celles en validation automatique) à l'ouverture
 * de l'app et à chaque retour sur l'onglet. Les lectures de l'API n'écrivent jamais : c'est
 * cette mutation qui fait avancer les récurrences. Rafraîchit les écrans si quelque chose a changé.
 */
export function useRecurringSync(enabled: boolean) {
  const trpc = useTRPC();
  const invalidate = useInvalidateFinance();
  const { mutate } = useMutation(
    trpc.recurring.sync.mutationOptions({
      onSuccess: (r) => {
        if (r.created + r.posted > 0) void invalidate();
      },
    }),
  );
  useEffect(() => {
    if (!enabled) return;
    mutate({});
    const onVisible = () => {
      if (document.visibilityState === "visible") mutate({});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [enabled, mutate]);
}
