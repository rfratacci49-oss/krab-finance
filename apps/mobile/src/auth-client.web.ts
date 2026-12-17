import { createAuthClient } from "better-auth/react";
import { API_URL } from "./env";

/**
 * Aperçu web : pas de SecureStore. La session repose sur le cookie HTTP de l'API,
 * envoyé par le navigateur (credentials: "include").
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  fetchOptions: { credentials: "include" },
});

export const apiCredentials: RequestCredentials = "include";

export async function apiHeaders(): Promise<Record<string, string>> {
  return {};
}
