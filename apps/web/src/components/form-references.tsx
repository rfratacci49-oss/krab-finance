"use client";

import { Skeleton } from "@krab/ui-web";
import type { ReactNode } from "react";
import { QueryError } from "./query-error";

/** Sous-ensemble d'un résultat `useQuery` utile ici. */
interface RefQuery {
  data: unknown;
  isPending: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
}

/**
 * Affiche un formulaire seulement quand ses listes de référence (comptes, catégories, projets…)
 * sont chargées. En cas d'échec, une erreur avec « Réessayer » remplace le formulaire : on ne
 * présente jamais une liste vide qui laisserait croire qu'il n'existe aucun compte ou catégorie.
 */
export function FormReferences({
  queries,
  what,
  children,
}: {
  queries: readonly RefQuery[];
  /** Ex. « les comptes et catégories ». */
  what: string;
  children: ReactNode;
}) {
  // Une erreur de rafraîchissement avec des données déjà en cache ne bloque pas la saisie.
  const failed = queries.filter((q) => !!q.error && q.data === undefined);
  if (failed.length) {
    return (
      <QueryError
        error={failed[0]!.error}
        what={what}
        onRetry={() => Promise.all(failed.map((q) => q.refetch()))}
      />
    );
  }
  if (queries.some((q) => q.isPending)) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Chargement du formulaire">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-24" />
      </div>
    );
  }
  return <>{children}</>;
}
