import * as SecureStore from "expo-secure-store";

/**
 * Préférences locales de l'appareil, stockées dans le trousseau sécurisé (SecureStore).
 * Variante web : storage.web.ts (localStorage), utilisée uniquement pour l'aperçu.
 */
export const STORAGE_KEYS = {
  biometricEnabled: "krabfinance.biometric_enabled",
  lastAccountId: "krabfinance.last_account_id",
} as const;

export function getItem(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(key);
}

export async function setItem(key: string, value: string | null): Promise<void> {
  if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}
