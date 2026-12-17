import * as LocalAuthentication from "expo-local-authentication";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/Button";
import { STORAGE_KEYS, getItem, setItem } from "@/storage";
import { fontSize, spacing, useTheme } from "@/theme";

/** Verrouillage au retour au premier plan après 5 minutes d'arrière-plan (US-8.1). */
export const LOCK_AFTER_MS = 5 * 60 * 1000;

interface BiometricContextValue {
  /** L'appareil a un capteur ET une biométrie enrôlée. */
  supported: boolean;
  enabled: boolean;
  /** Active (après une authentification de confirmation) ou désactive le verrou. Renvoie l'état final. */
  setEnabled: (value: boolean) => Promise<boolean>;
}

const BiometricContext = createContext<BiometricContextValue>({
  supported: false,
  enabled: false,
  setEnabled: async () => false,
});

export const useBiometric = () => useContext(BiometricContext);

const isWeb = Platform.OS === "web";

async function biometricAvailable() {
  if (isWeb) return false;
  try {
    const [hardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hardware && enrolled;
  } catch {
    return false;
  }
}

/** Biométrie, avec repli sur le code de l'appareil. */
async function authenticate(promptMessage: string) {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: "Annuler",
    fallbackLabel: "Utiliser le code",
    disableDeviceFallback: false,
  });
  return result.success;
}

/**
 * Fournit le réglage du verrou biométrique et masque l'application tant qu'elle est verrouillée.
 * Pas de biométrie enrôlée (ou aperçu web) : jamais de verrou.
 */
export function BiometricProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(isWeb);
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const enabledRef = useRef(false);
  const backgroundSince = useRef<number | null>(null);
  const authenticating = useRef(false);

  useEffect(() => {
    if (isWeb) return;
    let cancelled = false;
    void (async () => {
      const [available, stored] = await Promise.all([
        biometricAvailable(),
        getItem(STORAGE_KEYS.biometricEnabled).catch(() => null),
      ]);
      if (cancelled) return;
      const on = available && stored === "1";
      setSupported(available);
      setEnabledState(on);
      enabledRef.current = on;
      setLocked(on);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // « background » seulement : l'invite biométrique elle-même fait passer iOS en « inactive ».
  useEffect(() => {
    if (isWeb) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        backgroundSince.current ??= Date.now();
      } else if (state === "active") {
        const since = backgroundSince.current;
        backgroundSince.current = null;
        if (since === null || !enabledRef.current || Date.now() - since < LOCK_AFTER_MS) return;
        void biometricAvailable().then((available) => {
          setSupported(available);
          if (available) setLocked(true);
        });
      }
    });
    return () => sub.remove();
  }, []);

  const unlock = useCallback(async () => {
    if (authenticating.current) return;
    authenticating.current = true;
    try {
      if (!(await biometricAvailable())) {
        // Biométrie retirée de l'appareil entre-temps : plus de verrou possible.
        setLocked(false);
        return;
      }
      if (await authenticate("Déverrouille Krab Finance")) setLocked(false);
    } finally {
      authenticating.current = false;
    }
  }, []);

  // Invite affichée automatiquement dès le verrouillage.
  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  const setEnabled = useCallback(async (value: boolean) => {
    if (value) {
      if (!(await biometricAvailable())) return false;
      if (!(await authenticate("Confirme pour activer le verrouillage"))) return false;
    }
    await setItem(STORAGE_KEYS.biometricEnabled, value ? "1" : null);
    enabledRef.current = value;
    setEnabledState(value);
    return value;
  }, []);

  const value = useMemo(
    () => ({ supported, enabled, setEnabled }),
    [supported, enabled, setEnabled],
  );

  return (
    <BiometricContext.Provider value={value}>
      {children}
      {!ready || locked ? <LockScreen pending={!ready} onUnlock={unlock} /> : null}
    </BiometricContext.Provider>
  );
}

function LockScreen({ pending, onUnlock }: { pending: boolean; onUnlock: () => void }) {
  const c = useTheme();
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.lock, { backgroundColor: c.background }]}
      accessibilityViewIsModal
      testID="ecran-verrouille"
    >
      {pending ? null : (
        <>
          <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
            Krab Finance est verrouillé
          </Text>
          <Text style={[styles.text, { color: c.textMuted }]}>
            Utilise ta biométrie ou le code de ton appareil pour accéder à tes comptes.
          </Text>
          <Button label="Déverrouiller" onPress={onUnlock} testID="deverrouiller" />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  lock: { alignItems: "stretch", justifyContent: "center", padding: spacing[6], gap: spacing[4] },
  title: { fontSize: fontSize.xl, fontWeight: "700", textAlign: "center" },
  text: { fontSize: fontSize.base, textAlign: "center" },
});
