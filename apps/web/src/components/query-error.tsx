"use client";

import { Button, cn } from "@krab/ui-web";
import { useState } from "react";
import { errorMessage } from "@/lib/errors";

/**
 * Erreur de chargement compréhensible, avec un bouton « Réessayer » si `onRetry` est fourni.
 * Utilisée à la place d'un skeleton infini quand une requête échoue.
 */
export function QueryError({
  error,
  what,
  onRetry,
  className,
}: {
  error: unknown;
  what: string;
  onRetry?: () => unknown;
  className?: string;
}) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-start gap-2 rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger",
        className,
      )}
    >
      <p>
        Impossible de charger {what}. {errorMessage(error, "Vérifie ta connexion puis réessaie.")}
      </p>
      {onRetry ? (
        <Button
          type="button"
          variant="secondary"
          className="h-9"
          loading={retrying}
          onClick={async () => {
            setRetrying(true);
            try {
              await onRetry();
            } finally {
              setRetrying(false);
            }
          }}
        >
          Réessayer
        </Button>
      ) : null}
    </div>
  );
}
