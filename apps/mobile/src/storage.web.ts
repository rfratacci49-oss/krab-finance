/** Aperçu web : pas de SecureStore, on se contente de localStorage pour des préférences non sensibles. */
export const STORAGE_KEYS = {
  biometricEnabled: "krabfinance.biometric_enabled",
  lastAccountId: "krabfinance.last_account_id",
} as const;

export async function getItem(key: string): Promise<string | null> {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    /* stockage indisponible (navigation privée) : préférence non mémorisée */
  }
}
