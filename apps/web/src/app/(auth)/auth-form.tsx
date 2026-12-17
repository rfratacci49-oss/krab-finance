"use client";

import { Button, Card, TextField } from "@krab/ui-web";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { signIn, signUp } from "@/lib/auth-client";

export function AuthForm({ mode }: { mode: "signin" | "signup" }) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    const result =
      mode === "signup"
        ? await signUp.email({ email, password, name: String(form.get("name")) })
        : await signIn.email({ email, password });
    setLoading(false);
    if (result.error) {
      setError(
        mode === "signin"
          ? "Email ou mot de passe incorrect."
          : "L'inscription a échoué. Vérifie l'email et le mot de passe (12 caractères minimum), puis réessaie.",
      );
      return;
    }
    // Rechargement complet : garantit une session à jour dans tout le client.
    window.location.replace("/");
  }

  return (
    <Card>
      <h1 className="text-xl font-semibold">
        {mode === "signin" ? "Connexion" : "Créer un compte"}
      </h1>
      <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4" noValidate>
        {mode === "signup" ? (
          <TextField label="Prénom" name="name" autoComplete="given-name" required />
        ) : null}
        <TextField label="Email" name="email" type="email" autoComplete="email" required />
        <TextField
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          minLength={12}
          hint={mode === "signup" ? "12 caractères minimum." : undefined}
          required
        />
        {error ? (
          <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" loading={loading}>
          {mode === "signin" ? "Se connecter" : "Créer mon compte"}
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-fg-muted">
        {mode === "signin" ? (
          <>
            Pas encore de compte ?{" "}
            <Link className="text-primary underline-offset-4 hover:underline" href="/inscription">
              S&apos;inscrire
            </Link>
          </>
        ) : (
          <>
            Déjà inscrit ?{" "}
            <Link className="text-primary underline-offset-4 hover:underline" href="/connexion">
              Se connecter
            </Link>
          </>
        )}
      </p>
    </Card>
  );
}
