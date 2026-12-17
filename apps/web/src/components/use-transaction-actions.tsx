"use client";

import { useTRPC } from "@krab/api-client";
import { abs } from "@krab/domain";
import { ConfirmDialog, useToast } from "@krab/ui-web";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "@/lib/errors";
import { formatDate, money, todayIso } from "@/lib/format";
import type { TransactionItem } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/**
 * Actions communes sur une transaction : duplication à la date du jour et suppression.
 * Transaction simple : suppression directe, annulable 10 s via un toast (R4).
 * Transfert : confirmation préalable, sans annulation.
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
      onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
    }),
  );

  function removeNow(tx: TransactionItem) {
    remove.mutate(
      { id: tx.id },
      {
        onSuccess: async () => {
          await invalidate();
          toast({
            message: `Transaction « ${tx.label} » supprimée`,
            duration: 10_000,
            action: { label: "Annuler", onClick: () => restore.mutate({ id: tx.id }) },
          });
        },
      },
    );
  }

  function removeTransfer(tx: TransactionItem) {
    remove.mutate(
      { id: tx.id },
      {
        onSuccess: async () => {
          setToDelete(null);
          await invalidate();
          toast({ message: "Transfert supprimé", tone: "success" });
        },
      },
    );
  }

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
      title="Supprimer ce transfert ?"
      description={
        toDelete ? (
          <>
            « {toDelete.label} » du {formatDate(toDelete.date)} ({money(abs(toDelete.amount))}). Les
            deux mouvements du transfert seront supprimés.
          </>
        ) : undefined
      }
      confirmLabel="Supprimer"
      loading={remove.isPending}
      onConfirm={() => toDelete && removeTransfer(toDelete)}
      onClose={() => setToDelete(null)}
    />
  );

  return {
    requestDelete: (tx: TransactionItem) =>
      tx.type === "transfer" ? setToDelete(tx) : removeNow(tx),
    duplicate: (tx: TransactionItem) => duplicate.mutate({ id: tx.id, date: todayIso() }),
    dialog,
  };
}
