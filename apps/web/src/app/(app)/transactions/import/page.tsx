import { Skeleton } from "@krab/ui-web";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportView } from "./import-view";

export const metadata: Metadata = { title: "Importer un relevé" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <ImportView />
    </Suspense>
  );
}
