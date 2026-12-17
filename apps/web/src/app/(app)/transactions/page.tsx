import { Skeleton } from "@krab/ui-web";
import type { Metadata } from "next";
import { Suspense } from "react";
import { TransactionsView } from "./transactions-view";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <TransactionsView />
    </Suspense>
  );
}
