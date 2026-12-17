import { expoClient } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { API_URL } from "./env";

/** Le jeton de session est stocké dans le trousseau sécurisé de l'appareil (SecureStore). */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({ scheme: "krabfinance", storagePrefix: "krabfinance", storage: SecureStore }),
  ],
});
