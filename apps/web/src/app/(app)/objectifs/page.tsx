import type { Metadata } from "next";
import { GoalsView } from "./goals-view";

export const metadata: Metadata = { title: "Objectifs" };

export default function Page() {
  return <GoalsView />;
}
