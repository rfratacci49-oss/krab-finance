"use client";

import { useTRPC } from "@krab/api-client";
import { describeRule } from "@krab/domain";
import { ConfirmDialog, SelectField, Skeleton, useToast } from "@krab/ui-web";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/lib/errors";
import { formatDate, money } from "@/lib/format";
import type { Goal } from "@/lib/types";
import { useInvalidateFinance } from "@/lib/use-invalidate";

/**
 * G8 : « Programmer un virement mensuel ». L'API propose un modèle (`goal.suggestRecurring`,
 * qui ne crée rien) ; on le montre, l'utilisateur peut changer le compte débité, puis on le
 * passe tel quel à `recurring.create`. Chaque échéance reste à valider dans Récurrences.
 */
export function GoalRecurringDialog({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const router = useRouter();
  const invalidate = useInvalidateFinance();
  const [fromAccountId, setFromAccountId] = useState<string | undefined>(undefined);
  const open = goal !== null;

  const suggestion = useQuery({
    ...trpc.goal.suggestRecurring.queryOptions({ id: goal?.id ?? "", fromAccountId }),
    enabled: open,
    retry: false,
    // Changement de compte débité : on garde le modèle affiché pendant le rechargement.
    placeholderData: keepPreviousData,
  });
  const accounts = useQuery({ ...trpc.account.list.queryOptions(), enabled: open });
  const create = useMutation(
    trpc.recurring.create.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast({
          message: `Virement mensuel programmé pour « ${goal?.name ?? ""} »`,
          tone: "success",
          action: { label: "Voir les récurrences", onClick: () => router.push("/recurrences") },
          duration: 10_000,
        });
        close();
      },
    }),
  );

  function close() {
    setFromAccountId(undefined);
    create.reset();
    onClose();
  }

  const s = suggestion.data;
  const toName = goal?.accountName ?? "le compte de l'objectif";
  const debitable = (accounts.data ?? []).filter((a) => a.id !== goal?.accountId);

  return (
    <ConfirmDialog
      open={open}
      tone="primary"
      title="Programmer un virement mensuel"
      description={
        <>
          Un virement récurrent vers {toName}, à valider chaque mois dans{" "}
          <Link href="/recurrences" className="font-medium text-primary hover:underline">
            Récurrences
          </Link>
          . Rien n&apos;est débité sans ton accord.
        </>
      }
      confirmLabel="Programmer le virement"
      loading={create.isPending || suggestion.isFetching}
      disabled={!s || Boolean(suggestion.error)}
      onConfirm={() => s && create.mutate(s)}
      onClose={close}
    >
      {suggestion.isPending ? (
        <Skeleton className="h-28" />
      ) : suggestion.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(suggestion.error, "Impossible de préparer le virement.")}{" "}
          <button
            type="button"
            onClick={() => void suggestion.refetch()}
            className="font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Réessayer
          </button>
        </p>
      ) : s ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface-muted/50 p-3 text-sm">
          <dt className="text-fg-muted">Montant</dt>
          <dd className="font-semibold tabular-nums">{money(s.template.amount)} par mois</dd>
          <dt className="text-fg-muted">Vers</dt>
          <dd>{toName}</dd>
          <dt className="text-fg-muted">Quand</dt>
          <dd>
            {describeRule(s.rule, s.startDate)}, du {formatDate(s.startDate)}
            {s.endDate ? ` au ${formatDate(s.endDate)}` : ""}
          </dd>
          <dt className="text-fg-muted">Libellé</dt>
          <dd className="break-words">{s.template.label}</dd>
        </dl>
      ) : null}
      {debitable.length > 0 ? (
        <SelectField
          label="Depuis le compte"
          value={fromAccountId ?? s?.template.fromAccountId ?? ""}
          onChange={(e) => setFromAccountId(e.target.value || undefined)}
          options={[
            ...(fromAccountId || s ? [] : [{ value: "", label: "Choisis un compte" }]),
            ...debitable.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
      ) : null}
      {create.error ? (
        <p className="text-sm text-danger" role="alert">
          {errorMessage(create.error, "Impossible de programmer le virement.")}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
