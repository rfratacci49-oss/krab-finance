import { EmptyState } from "@krab/ui-web";
import type { Metadata } from "next";
import { PageHeader } from "../page-header";

export const metadata: Metadata = { title: "Projets" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Projets"
        description="Budgets ponctuels : vacances, déménagement, travaux…"
      />
      <EmptyState
        title="Bientôt disponible"
        description="Cette section arrive avec le MVP Web (phase 3)."
      />
    </>
  );
}
