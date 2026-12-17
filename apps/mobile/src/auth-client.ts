import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { API_URL } from "./env";

/**
 * iOS / Android : le jeton de session est stocké dans le trousseau sécurisé (SecureStore)
 * et envoyé à l'API dans l'en-tête Cookie. Variante web : auth-client.web.ts.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({ scheme: "krabfinance", storagePrefix: "krabfinance", storage: SecureStore }),
  ],
});

/** Mode d'envoi des identifiants pour tRPC : en-tête explicite, pas de cookie du navigateur. */
export const apiCredentials: RequestCredentials = "omit";

export async function apiHeaders(): Promise<Record<string, string>> {
  const cookie = await authClient.getCookie();
  return cookie ? { Cookie: cookie } : {};
}
