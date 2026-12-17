import type { Metadata } from "next";
import { AuthForm } from "../auth-form";

export const metadata: Metadata = { title: "Connexion" };

export default function Page() {
  return <AuthForm mode="signin" />;
}
