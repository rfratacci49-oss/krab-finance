import type { Metadata } from "next";
import { ACCOUNT_DELETED_QUERY } from "@/lib/session";
import { AuthForm } from "../auth-form";

export const metadata: Metadata = { title: "Connexion" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const notice =
    params[ACCOUNT_DELETED_QUERY.key] === ACCOUNT_DELETED_QUERY.value
      ? "Ton compte a été supprimé."
      : undefined;
  return <AuthForm mode="signin" notice={notice} />;
}
