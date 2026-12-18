import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: "Krab Finance", template: "%s · Krab Finance" },
  description: "Gestion de budget personnel",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Nonce CSP posé par src/proxy.ts. Lire les en-têtes rend chaque page dynamique : c'est voulu,
  // un nonce doit être unique par requête (Next l'applique lui-même à ses scripts).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="fr" suppressHydrationWarning className={inter.variable}>
      <body className="min-h-dvh font-sans antialiased">
        <Providers nonce={nonce}>{children}</Providers>
      </body>
    </html>
  );
}
