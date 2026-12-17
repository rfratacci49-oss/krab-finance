import type { Metadata } from "next";
import { ProjectsView } from "./projects-view";

export const metadata: Metadata = { title: "Projets" };

export default function Page() {
  return <ProjectsView />;
}
