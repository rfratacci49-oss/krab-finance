"use client";

import { useTRPC } from "@krab/api-client";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, accountCreateInput } from "@krab/validation";
import { Button, Card, EmptyState, SelectField, Skeleton, TextField } from "@krab/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { money } from "@/lib/format";
import { PageHeader } from "../page-header";

/** Date du jour en heure locale (toISOString donnerait la date UTC, donc parfois la veille). */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function AccountsView() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const accounts = useQuery(trpc.account.list.queryOptions());
  const [formOpen, setFormOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.account.list.queryKey() }),
      queryClient.invalidateQueries({ queryKey: trpc.account.netWorth.queryKey() }),
    ]);

  const create = useMutation(
    trpc.account.create.mutationOptions({
      onSuccess: async () => {
        setFormOpen(false);
        await invalidate();
      },
    }),
  );
  const archive = useMutation(trpc.account.archive.mutationOptions({ onSuccess: invalidate }));

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = accountCreateInput.safeParse({
      ...form,
      initialBalance: form.initialBalance || "0",
      color: form.color || null,
      note: form.note || null,
    });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  return (
    <>
      <PageHeader
        title="Comptes"
        description="Comptes courants, livrets, épargne et autres supports."
        action={
          <Button onClick={() => setFormOpen((v) => !v)} aria-expanded={formOpen}>
            <Plus className="size-4" aria-hidden /> Nouveau compte
          </Button>
        }
      />

      {formOpen ? (
        <Card className="mb-6">
          <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
            <TextField
              label="Nom du compte"
              name="name"
              placeholder="Compte courant"
              error={errors.name}
              required
            />
            <SelectField
              label="Type"
              name="type"
              defaultValue="checking"
              options={ACCOUNT_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE_LABELS[t] }))}
            />
            <TextField
              label="Solde initial (€)"
              name="initialBalance"
              inputMode="decimal"
              placeholder="0,00"
              error={errors.initialBalance}
            />
            <TextField
              label="Date d'ouverture"
              name="openingDate"
              type="date"
              defaultValue={today()}
              error={errors.openingDate}
            />
            <TextField label="Couleur" name="color" type="color" defaultValue="#4f46e5" />
            <TextField label="Commentaire" name="note" placeholder="Facultatif" />
            {create.error ? (
              <p className="text-sm text-danger sm:col-span-2" role="alert">
                Impossible de créer le compte : {create.error.message}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" loading={create.isPending}>
                Créer le compte
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {accounts.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : accounts.error ? (
        <p role="alert" className="text-sm text-danger">
          Impossible de charger les comptes. Vérifie ta connexion puis réessaie.
        </p>
      ) : accounts.data.length === 0 ? (
        <EmptyState title="Aucun compte" description="Commence par ajouter ton compte courant." />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {accounts.data.map((a) => (
            <li key={a.id} className="flex items-center gap-4 px-5 py-4">
              <span
                className="size-3 shrink-0 rounded-full"
                style={{ background: a.color ?? "var(--kf-primary)" }}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.name}</p>
                <p className="text-xs text-fg-muted">{ACCOUNT_TYPE_LABELS[a.type]}</p>
              </div>
              <p className="font-semibold tabular-nums">{money(a.currentBalance)}</p>
              <Button
                variant="ghost"
                aria-label={`Archiver ${a.name}`}
                title="Archiver"
                onClick={() => {
                  if (window.confirm(`Archiver « ${a.name} » ? Son historique sera conservé.`))
                    archive.mutate({ id: a.id });
                }}
              >
                <Archive className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
