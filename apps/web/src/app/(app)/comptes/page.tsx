import type { Metadata } from "next";
import { AccountsView } from "./accounts-view";

export const metadata: Metadata = { title: "Comptes" };

export default function Page() {
  return <AccountsView />;
}
