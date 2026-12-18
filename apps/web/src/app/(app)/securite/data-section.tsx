"use client";

import { useTRPCClient } from "@krab/api-client";
import { Button, Card, CheckboxField, ConfirmDialog, TextField, useToast } from "@krab/ui-web";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { errorMessage } from "@/lib/errors";
import { ACCOUNT_DELETED_LOGIN_URL } from "@/lib/session";

/** Date locale au format AAAA-MM-JJ (nom du fichier d'export). */
function localDate(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Téléchargement côté client via un lien `blob:` (aucun script inline : compatible CSP stricte).
 * Le lien est retiré et l'URL révoquée juste après le clic.
 */
function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Message lisible pour une erreur Better Auth de suppression de compte. */
function deleteErrorMessage(error: { status: number; code?: string | undefined }) {
  if (error.code === "INVALID_PASSWORD" || error.status === 400)
    return "Mot de passe incorrect. Ton compte n'a pas été supprimé.";
  if (error.status === 401) return "Ta session a expiré. Reconnecte-toi puis recommence.";
  if (error.status === 429) return "Trop de tentatives. Patiente une minute avant de réessayer.";
  return "La suppression a échoué. Réessaie.";
}

export function DataSection() {
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const exportData = useMutation({
    // Client tRPC direct : l'export n'est pas conservé dans le cache React Query.
    mutationFn: () => trpcClient.account.exportData.query(),
    onSuccess: (data) => {
      downloadJson(data, `krab-finance-export-${localDate()}.json`);
      toast({ message: "Export téléchargé.", tone: "success" });
    },
    onError: (e) =>
      toast({ message: errorMessage(e, "L'export a échoué. Réessaie."), tone: "error" }),
  });

  const deleteAccount = useMutation({
    mutationFn: async (pwd: string) => {
      const res = await authClient.deleteUser({ password: pwd });
      if (res.error) throw new Error(deleteErrorMessage(res.error));
    },
    onSuccess: () => {
      // Plus aucune donnée de l'ancien compte en mémoire, puis rechargement complet.
      queryClient.clear();
      window.location.replace(ACCOUNT_DELETED_LOGIN_URL);
    },
    onError: (e) => setDeleteError(errorMessage(e, "La suppression a échoué. Réessaie.")),
  });

  function openConfirm() {
    setPassword("");
    setUnderstood(false);
    setDeleteError(null);
    setConfirming(true);
  }

  function closeConfirm() {
    if (deleteAccount.isPending) return;
    setConfirming(false);
    setPassword("");
  }

  function submitDelete(e?: FormEvent) {
    e?.preventDefault();
    if (!password) {
      setDeleteError("Saisis ton mot de passe pour confirmer.");
      return;
    }
    if (!understood) {
      setDeleteError("Coche la case pour confirmer que tu comprends que c'est définitif.");
      return;
    }
    setDeleteError(null);
    deleteAccount.mutate(password);
  }

  return (
    <section aria-labelledby="data-title" className="mt-10">
      <h2 id="data-title" className="mb-3 text-base font-semibold">
        Mes données
      </h2>

      <div className="flex flex-col gap-4">
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">Exporter mes données</p>
            <p className="mt-1 text-fg-muted">
              Télécharge toutes tes données (comptes, transactions, budgets, projets…) dans un
              fichier JSON. Les montants y sont exprimés en centimes.
            </p>
            <p className="mt-2 text-fg-muted">
              Pour un tableau à ouvrir dans Excel, utilise Exporter sur la page{" "}
              <Link href="/transactions" className="font-medium text-primary hover:underline">
                Transactions
              </Link>
              .
            </p>
          </div>
          <Button
            variant="secondary"
            loading={exportData.isPending}
            onClick={() => exportData.mutate()}
          >
            <Download className="size-4" aria-hidden /> Exporter mes données
          </Button>
        </Card>

        <Card className="flex flex-wrap items-center justify-between gap-4 border-danger/50">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-danger">Supprimer mon compte</p>
            <p className="mt-1 text-fg-muted">
              La suppression est immédiate et définitive : ton compte et toutes tes données
              (comptes, transactions, budgets, projets, historique) sont effacés, sans retour
              possible. Pense à exporter tes données avant.
            </p>
          </div>
          <Button variant="danger" onClick={openConfirm}>
            <Trash2 className="size-4" aria-hidden /> Supprimer mon compte
          </Button>
        </Card>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Supprimer définitivement ton compte ?"
        description="Toutes tes données seront effacées immédiatement. Cette action est irréversible."
        confirmLabel="Supprimer mon compte"
        loading={deleteAccount.isPending}
        onConfirm={() => submitDelete()}
        onClose={closeConfirm}
      >
        <form onSubmit={submitDelete} className="flex flex-col gap-4" noValidate>
          <TextField
            label="Mot de passe"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <CheckboxField
            label="Je comprends que c'est définitif"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          {deleteError ? (
            <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger" role="alert">
              {deleteError}
            </p>
          ) : null}
        </form>
      </ConfirmDialog>
    </section>
  );
}
