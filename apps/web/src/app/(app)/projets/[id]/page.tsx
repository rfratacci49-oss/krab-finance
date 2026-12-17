import type { Metadata } from "next";
import { ProjectDetailView } from "./project-detail-view";

export const metadata: Metadata = { title: "Projet" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectDetailView id={id} />;
}
