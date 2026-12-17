import { Skeleton } from "@krab/ui-web";
import type { Metadata } from "next";
import { Suspense } from "react";
import { BudgetsView } from "./budgets-view";

export const metadata: Metadata = { title: "Budgets" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <BudgetsView />
    </Suspense>
  );
}
