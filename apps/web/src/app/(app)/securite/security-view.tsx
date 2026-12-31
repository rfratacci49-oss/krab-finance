"use client";

import { Badge, Button, Card, ConfirmDialog, Skeleton, useToast } from "@krab/ui-web";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Monitor, Smartphone } from "lucide-react";
import { useState } from "react";
import { QueryError } from "@/components/query-error";
import { authClient, signOut, useSession } from "@/lib/auth-client";
import { EXPIRED_LOGIN_URL } from "@/lib/session";
import { describeUserAgent } from "@/lib/user-agent";
import { PageHeader } from "../page-header";
import { DataSection } from "./data-section";
import { WidgetSection } from "./widget-section";

const SESSIONS_KEY = ["auth", "sessions"] as const;

/** Erreur Better Auth (`{ status, code, message }`) convertie en Error lisible. */
class AuthRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(
      status === 401
        ? "Ta session a expiré. Reconnecte-toi."
        : status === 429
          ? "Trop de requêtes. Patiente quelques secondes."
          : "Une erreur est survenue. Réessaie.",
    );
  }
}

function toError(error: { status: number; code?: string | undefined }) {
  return new AuthRequestError(error.status, error.code);
}

const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const formatDateTime = (d: Date | string) => dateTime.format(new Date(d));

const isMobileUa = (ua: string | null | undefined) =>
  !!ua && (/iPhone|iPad|Android|Mobile/i.test(ua) || !/Mozilla/i.test(ua));

export function SecurityView() {
  const { data: current } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [revoking, setRevoking] = useState<{ token: string; label: string } | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: async () => {
      const res = await authClient.listSessions();
      if (res.error) throw toError(res.error);
      // La session la plus récemment utilisée en premier.
      return [...res.data].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    },
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });

  const revoke = useMutation({
    mutationFn: async (token: string) => {
      const res = await authClient.revokeSession({ token });
      if (res.error) throw toError(res.error);
    },
    onSuccess: async () => {
      setRevoking(null);
      toast({ message: "Appareil déconnecté.", tone: "success" });
      await refresh();
    },
    onError: (e) => toast({ message: e.message, tone: "error" }),
  });

  const revokeOthers = useMutation({
    mutationFn: async () => {
      const res = await authClient.revokeOtherSessions();
      if (res.error) throw toError(res.error);
    },
    onSuccess: async () => {
      setRevokingOthers(false);
      toast({ message: "Les autres appareils ont été déconnectés.", tone: "success" });
      await refresh();
    },
    onError: (e) => toast({ message: e.message, tone: "error" }),
  });

  // Better Auth n'affiche la liste qu'à une session « récente » (connexion de moins d'un jour).
  const notFresh =
    sessions.error instanceof AuthRequestError &&
    sessions.error.status === 403 &&
    sessions.error.code === "SESSION_NOT_FRESH";

  async function reconnect() {
    await signOut().catch(() => undefined);
    window.location.replace(EXPIRED_LOGIN_URL);
  }

  const currentId = current?.session.id;
  const others = sessions.data?.filter((s) => s.id !== currentId) ?? [];

  return (
    <>
      <PageHeader
        title="Sécurité"
        description="Réglages du compte : appareils connectés, sessions actives et données personnelles."
      />

      <section aria-labelledby="sessions-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="sessions-title" className="text-base font-semibold">
            Sessions actives
          </h2>
          <Button
            variant="secondary"
            onClick={() => setRevokingOthers(true)}
            disabled={!sessions.data || others.length === 0}
          >
            <LogOut className="size-4" aria-hidden /> Déconnecter les autres appareils
          </Button>
        </div>

        {sessions.isPending ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : notFresh ? (
          <Card className="flex flex-col items-start gap-3 text-sm">
            <p>
              Par sécurité, la liste des appareils n&apos;est visible que peu après une connexion.
              Reconnecte-toi pour la consulter.
            </p>
            <Button variant="secondary" onClick={reconnect}>
              Me reconnecter
            </Button>
          </Card>
        ) : sessions.error ? (
          <QueryError
            error={sessions.error}
            what="les sessions"
            onRetry={() => sessions.refetch()}
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {sessions.data.map((s) => {
              const isCurrent = s.id === currentId;
              const label = describeUserAgent(s.userAgent);
              const Icon = isMobileUa(s.userAgent) ? Smartphone : Monitor;
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <Icon className="size-5 shrink-0 text-fg-muted" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {label}
                      {isCurrent ? <Badge tone="primary">Cet appareil</Badge> : null}
                    </p>
                    <p className="text-xs text-fg-muted">
                      Connecté le {formatDateTime(s.createdAt)} · Dernière activité le{" "}
                      {formatDateTime(s.updatedAt)}
                      {s.ipAddress ? ` · IP ${s.ipAddress}` : ""}
                    </p>
                  </div>
                  {isCurrent ? null : (
                    <Button
                      variant="ghost"
                      className="h-9"
                      onClick={() => setRevoking({ token: s.token, label })}
                      aria-label={`Déconnecter ${label}, connecté le ${formatDateTime(s.createdAt)}`}
                    >
                      Déconnecter
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-xs text-fg-muted">
          Un appareil que tu ne reconnais pas ? Déconnecte-le sans attendre.
        </p>
      </section>

      <WidgetSection />

      <DataSection />

      <ConfirmDialog
        open={revoking !== null}
        title="Déconnecter cet appareil ?"
        description={
          revoking
            ? `${revoking.label} devra se reconnecter avec ton email et ton mot de passe.`
            : undefined
        }
        confirmLabel="Déconnecter"
        loading={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.token)}
        onClose={() => setRevoking(null)}
      />
      <ConfirmDialog
        open={revokingOthers}
        title="Déconnecter les autres appareils ?"
        description="Toutes les sessions sauf celle-ci seront fermées. Ces appareils devront se reconnecter."
        confirmLabel="Tout déconnecter"
        loading={revokeOthers.isPending}
        onConfirm={() => revokeOthers.mutate()}
        onClose={() => setRevokingOthers(false)}
      />
    </>
  );
}
