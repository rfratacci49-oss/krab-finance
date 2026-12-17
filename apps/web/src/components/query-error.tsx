import { errorMessage } from "@/lib/errors";

export function QueryError({ error, what }: { error: unknown; what: string }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger"
    >
      Impossible de charger {what}. {errorMessage(error, "Vérifie ta connexion puis réessaie.")}
    </div>
  );
}
