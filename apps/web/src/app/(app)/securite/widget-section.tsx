"use client";

import { useTRPC, useTRPCClient } from "@krab/api-client";
import { Button, Card, ConfirmDialog, Skeleton, TextField, useToast } from "@krab/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { QueryError } from "@/components/query-error";
import { errorMessage } from "@/lib/errors";

const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });
const dayTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

/** Jetons en lecture seule du widget de bureau : création (jeton montré une fois) et révocation. */
export function WidgetSection() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const toast = useToast();
  /** Jeton en clair : gardé seulement ici, le temps de le copier. */
  const [token, setToken] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<{ id: string; label: string } | null>(null);

  const tokens = useQuery(trpc.widgetToken.list.queryOptions());
  const refresh = () => queryClient.invalidateQueries(trpc.widgetToken.list.queryFilter());

  const create = useMutation({
    // Client tRPC direct et résultat non renvoyé : le jeton n'entre pas dans le cache React Query.
    mutationFn: async () => {
      const created = await trpcClient.widgetToken.create.mutate();
      setToken(created.token);
    },
    onSuccess: refresh,
    onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => trpcClient.widgetToken.revoke.mutate({ id }),
    onSuccess: async () => {
      setRevoking(null);
      toast({ message: "Jeton révoqué.", tone: "success" });
      await refresh();
    },
    onError: (e) => toast({ message: errorMessage(e), tone: "error" }),
  });

  async function copy() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      toast({ message: "Jeton copié.", tone: "success" });
    } catch {
      toast({ message: "Copie impossible. Sélectionne le jeton et copie-le.", tone: "error" });
    }
  }

  return (
    <section aria-labelledby="widget-title" className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="widget-title" className="text-base font-semibold">
          Widget de bureau
        </h2>
        <Button
          variant="secondary"
          loading={create.isPending}
          disabled={token !== null}
          onClick={() => create.mutate()}
        >
          <KeyRound className="size-4" aria-hidden /> Créer un jeton
        </Button>
      </div>

      <Card className="flex flex-col gap-4 text-sm">
        <p className="text-fg-muted">
          Un jeton permet à un widget de lire ton reste à dépenser et ton budget prévu du mois, rien
          d&apos;autre. Déconnecter tes appareils ne le révoque pas : fais-le ici.
        </p>

        {token ? (
          <div role="status" className="flex flex-col gap-3 rounded-lg bg-surface-muted p-4">
            <TextField
              label="Ton nouveau jeton"
              hint="Copie-le maintenant : il ne sera plus jamais affiché."
              value={token}
              readOnly
              autoComplete="off"
              spellCheck={false}
              onFocus={(e) => e.target.select()}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={copy}>
                <Copy className="size-4" aria-hidden /> Copier
              </Button>
              <Button variant="ghost" onClick={() => setToken(null)}>
                J&apos;ai copié le jeton
              </Button>
            </div>
          </div>
        ) : null}

        {tokens.isPending ? (
          <Skeleton className="h-12" />
        ) : tokens.error ? (
          <QueryError error={tokens.error} what="les jetons" onRetry={() => tokens.refetch()} />
        ) : tokens.data.length === 0 ? (
          <p>Aucun jeton actif.</p>
        ) : (
          <ul className="divide-y divide-border">
            {tokens.data.map((t) => {
              const label = `Jeton créé le ${dayTime.format(t.createdAt)}`;
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{label}</p>
                    <p className="text-xs text-fg-muted">
                      Expire le {day.format(t.expiresAt)} ·{" "}
                      {t.lastUsedAt
                        ? `Utilisé le ${dayTime.format(t.lastUsedAt)}`
                        : "Jamais utilisé"}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    className="h-9"
                    onClick={() => setRevoking({ id: t.id, label })}
                    aria-label={`Révoquer : ${label}`}
                  >
                    Révoquer
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={revoking !== null}
        title="Révoquer ce jeton ?"
        description="Le widget qui l'utilise n'affichera plus ton budget."
        confirmLabel="Révoquer"
        loading={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        onClose={() => setRevoking(null)}
      />
    </section>
  );
}
