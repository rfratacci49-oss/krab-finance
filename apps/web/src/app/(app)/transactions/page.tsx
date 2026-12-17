import { EmptyState } from "@krab/ui-web";
import type { Metadata } from "next";
import { PageHeader } from "../page-header";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Transactions"
        description="Saisie, recherche et filtres des dépenses et revenus."
      />
      <EmptyState
        title="Bientôt disponible"
        description="Cette section arrive avec le MVP Web (phase 3)."
      />
    </>
  );
}
