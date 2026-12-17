"use client";

import { cn } from "@krab/ui-web";
import {
  FolderKanban,
  LayoutDashboard,
  LogOut,
  PiggyBank,
  ReceiptText,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOut, useSession } from "@/lib/auth-client";

const nav = [
  { href: "/", label: "Tableau de bord", short: "Accueil", Icon: LayoutDashboard },
  { href: "/comptes", label: "Comptes", short: "Comptes", Icon: Wallet },
  { href: "/transactions", label: "Transactions", short: "Transactions", Icon: ReceiptText },
  { href: "/budgets", label: "Budgets", short: "Budgets", Icon: PiggyBank },
  { href: "/projets", label: "Projets", short: "Projets", Icon: FolderKanban },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isPending && !session) router.replace("/connexion");
  }, [isPending, session, router]);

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
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-4">
          <ThemeToggle />
          <button
            type="button"
            onClick={async () => {
              await signOut();
              router.replace("/connexion");
            }}
            className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary"
            aria-label="Se déconnecter"
            title="Se déconnecter"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </aside>
      <nav
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-border bg-surface/95 py-1.5 backdrop-blur md:hidden"
        aria-label="Navigation principale (mobile)"
      >
        {nav.map(({ href, short, Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-w-11 flex-col items-center gap-0.5 px-2 py-1 text-[11px] text-fg-muted",
                active && "text-primary",
              )}
            >
              <Icon className="size-5" aria-hidden />
              {short}
            </Link>
          );
        })}
      </nav>
      <main className="min-w-0 flex-1 px-5 pt-6 pb-24 md:px-10 md:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
