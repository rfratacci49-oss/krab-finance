"use client";

import { cn } from "@krab/ui-web";
import {
  FolderKanban,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  ReceiptText,
  Repeat,
  ShieldCheck,
  Target,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOut, useSession } from "@/lib/auth-client";
import { EXPIRED_LOGIN_URL } from "@/lib/session";
import { useRecurringSync } from "@/lib/use-recurring-sync";

const nav = [
  { href: "/", label: "Tableau de bord", short: "Accueil", Icon: LayoutDashboard },
  { href: "/comptes", label: "Comptes", short: "Comptes", Icon: Wallet },
  { href: "/transactions", label: "Transactions", short: "Transactions", Icon: ReceiptText },
  { href: "/budgets", label: "Budgets", short: "Budgets", Icon: PiggyBank },
  { href: "/recurrences", label: "Récurrences", short: "Récurr.", Icon: Repeat },
  {
    href: "/projets",
    label: "Projets et enveloppes",
    short: "Projets",
    Icon: FolderKanban,
  },
  { href: "/objectifs", label: "Objectifs", short: "Object.", Icon: Target },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const loggingOut = useRef(false);
  useRecurringSync(Boolean(session));

  useEffect(() => {
    if (isPending || session || loggingOut.current) return;
    // Session absente, expirée ou révoquée : on purge le cookie éventuel (au mieux) puis on
    // passe par /connexion?session=expiree, que le proxy laisse afficher même si un cookie reste.
    void signOut()
      .catch(() => undefined)
      .finally(() => router.replace(EXPIRED_LOGIN_URL));
  }, [isPending, session, router]);

  async function logOut() {
    loggingOut.current = true;
    await signOut();
    router.replace("/connexion");
  }

  if (isPending || !session) {
    return (
      <div className="grid min-h-dvh place-items-center text-sm text-fg-muted">Chargement…</div>
    );
  }

  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface p-4 md:flex">
        <p className="px-2 py-1 text-base font-semibold tracking-tight">🦀 Krab Finance</p>
        <nav className="mt-6 flex flex-col gap-0.5" aria-label="Navigation principale">
          {nav.map(({ href, label, Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-fg-muted transition hover:bg-surface-muted hover:text-fg",
                  active && "bg-surface-muted font-medium text-fg",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-2 border-t border-border pt-4">
          <Link
            href="/securite"
            aria-current={pathname.startsWith("/securite") ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-fg-muted transition hover:bg-surface-muted hover:text-fg",
              pathname.startsWith("/securite") && "bg-surface-muted font-medium text-fg",
            )}
          >
            <ShieldCheck className="size-4" aria-hidden />
            Sécurité
          </Link>
          <div className="flex items-center justify-between gap-2">
            <ThemeToggle />
            <LogOutButton onClick={logOut} />
          </div>
        </div>
      </aside>
      <header className="fixed inset-x-0 top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface/95 px-4 py-1.5 backdrop-blur md:hidden">
        <p className="text-sm font-semibold tracking-tight">🦀 Krab Finance</p>
        <div className="flex items-center gap-1">
          <Link
            href="/securite"
            aria-current={pathname.startsWith("/securite") ? "page" : undefined}
            className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary aria-[current=page]:text-primary"
            aria-label="Sécurité"
            title="Sécurité"
          >
            <ShieldCheck className="size-4" aria-hidden />
          </Link>
          <ThemeToggle />
          <LogOutButton onClick={logOut} />
        </div>
      </header>
      <nav
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-border bg-surface/95 py-1.5 backdrop-blur md:hidden"
        aria-label="Navigation principale (mobile)"
      >
        {nav.map(({ href, label, short, Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              // Abréviation affichée (7 entrées sur un petit écran) : nom complet pour les lecteurs
              // d'écran, qui commence par le texte visible (WCAG 2.5.3).
              aria-label={short.endsWith(".") ? label : undefined}
              className={cn(
                "flex min-w-11 flex-col items-center gap-0.5 px-1 py-1 text-[11px] text-fg-muted",
                active && "text-primary",
              )}
            >
              <Icon className="size-5" aria-hidden />
              {short}
            </Link>
          );
        })}
      </nav>
      <main className="min-w-0 flex-1 px-5 pt-17 pb-24 md:px-10 md:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

function LogOutButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary"
      aria-label="Se déconnecter"
      title="Se déconnecter"
    >
      <LogOut className="size-4" aria-hidden />
    </button>
  );
}
