import { EmptyState } from "@krab/ui-web";
import type { Metadata } from "next";
import { PageHeader } from "../page-header";

export const metadata: Metadata = { title: "Budgets" };

export default function Page() {
  return (
    <>
      <PageHeader title="Budgets" description="Budgets mensuels : prévu, consommé, restant." />
      <EmptyState
        title="Bientôt disponible"
        description="Cette section arrive avec le MVP Web (phase 3)."
      />
    </>
  );
}
