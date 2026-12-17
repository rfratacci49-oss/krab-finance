"use client";

import { useTRPC } from "@krab/api-client";
import { ConfirmDialog, useToast } from "@krab/ui-web";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "@/lib/errors";
import { formatDate, signedMoney, todayIso } from "@/lib/format";
import type { TransactionItem } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/**
 * Actions communes sur une transaction : duplication à la date du jour,
 * suppression confirmée puis annulable 10 s via un toast (R4).
 */
export function useTransactionActions() {
  const trpc = useTRPC();
  const toast = useToast();
  const invalidate = useInvalidateFinance();
  const [toDelete, setToDelete] = useState<TransactionItem | null>(null);

  const restore = useMutation(
    trpc.transaction.restore.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Transaction restaurée", tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const remove = useMutation(
    trpc.transaction.delete.mutationOptions({
      onSuccess: async (_res, { id }) => {
        setToDelete(null);
        await invalidate();
        toast({
          message: "Transaction supprimée",
          duration: 10_000,
          action: { label: "Annuler", onClick: () => restore.mutate({ id }) },
        });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );
  const duplicate = useMutation(
    trpc.transaction.duplicate.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({ message: "Transaction dupliquée à la date du jour", tone: "success" });
      },
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  const dialog = (
    <ConfirmDialog
      open={!!toDelete}
      title={
        toDelete?.type === "transfer" ? "Supprimer ce transfert ?" : "Supprimer cette transaction ?"
      }
      description={
        toDelete ? (
          <>
            « {toDelete.label} » du {formatDate(toDelete.date)} ({signedMoney(toDelete.amount)}).
            {toDelete.type === "transfer"
              ? " Les deux mouvements du transfert seront supprimés."
              : ""}{" "}
            Tu pourras annuler pendant quelques secondes.
          </>
        ) : undefined
      }
      confirmLabel="Supprimer"
      loading={remove.isPending}
      onConfirm={() => toDelete && remove.mutate({ id: toDelete.id })}
      onClose={() => setToDelete(null)}
    />
  );

  return {
    requestDelete: setToDelete,
    duplicate: (tx: TransactionItem) => duplicate.mutate({ id: tx.id, date: todayIso() }),
    dialog,
  };
}
