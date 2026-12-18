import { useTRPC } from "@krab/api-client";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { useInvalidateFinance } from "./invalidate";

/**
 * Génère les échéances récurrentes (et valide celles en validation automatique) à l'ouverture
 * et à chaque retour au premier plan. Les lectures de l'API n'écrivent jamais : c'est cette
 * mutation qui fait avancer les récurrences (même règle que le Web).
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
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") mutate({});
    });
    return () => sub.remove();
  }, [enabled, mutate]);
}
