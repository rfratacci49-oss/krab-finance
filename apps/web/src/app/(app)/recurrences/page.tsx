import type { Metadata } from "next";
import { RecurrencesView } from "./recurrences-view";

export const metadata: Metadata = { title: "Récurrences" };

export default function Page() {
  return <RecurrencesView />;
}
