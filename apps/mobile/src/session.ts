import type { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { authClient } from "@/auth-client";
import { STORAGE_KEYS, setItem } from "@/storage";

/**
 * Déconnexion : la session est révoquée côté API EN PREMIER, puis chaque nettoyage local
 * est tenté indépendamment (l'échec de l'un n'empêche pas les suivants).
 */
export async function signOutAndCleanUp({
  queryClient,
  disableBiometric,
}: {
  queryClient: QueryClient;
  disableBiometric: () => Promise<unknown>;
}) {
  try {
    await authClient.signOut();
  } catch {
    /* hors ligne ou session déjà expirée : on nettoie quand même l'appareil */
  }
  try {
    await disableBiometric();
  } catch {
    /* préférence locale non effacée : sans session, le verrou ne protège plus rien */
  }
  try {
    await setItem(STORAGE_KEYS.lastAccountId, null);
  } catch {
    /* ignore */
  }
  try {
    queryClient.clear();
  } catch {
    /* ignore */
  }
  router.replace("/connexion");
}
