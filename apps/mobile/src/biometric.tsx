import { useQueryClient } from "@tanstack/react-query";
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
import {
  AppState,
  type AppStateStatus,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Button } from "@/components/Button";
import { signOutAndCleanUp } from "@/session";
import { STORAGE_KEYS, getItem, setItem } from "@/storage";
import { fontSize, radius, spacing, useTheme } from "@/theme";

/** Verrouillage au retour au premier plan après 5 minutes d'arrière-plan (US-8.1). */
export const LOCK_AFTER_MS = 5 * 60 * 1000;

interface BiometricContextValue {
  /** L'appareil a un capteur ET une biométrie enrôlée (condition pour ACTIVER le verrou). */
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

/** Capteur présent ET biométrie enrôlée. Laisse remonter les erreurs (échec fermé chez l'appelant). */
async function biometricAvailable() {
  const [hardware, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return hardware && enrolled;
}

/** Pour l'écran Réglages : une erreur de vérification vaut « non disponible ». */
async function biometricAvailableSafe() {
  if (isWeb) return false;
  try {
    return await biometricAvailable();
  } catch {
    return false;
  }
}

/** Biométrie, avec repli sur le code de l'appareil (seul moyen si la biométrie a été retirée). */
async function authenticate(promptMessage: string) {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: "Annuler",
    fallbackLabel: "Utiliser le code",
    disableDeviceFallback: false,
  });
  return result.success;
}

/** Raison pour laquelle l'écran verrouillé reste affiché sans invite système. */
type LockIssue = "check-failed" | "no-device-security" | "auth-failed" | null;

/**
 * Fournit le réglage du verrou biométrique et protège l'application :
 * - verrou (option activée) à l'ouverture et au retour après plus de 5 minutes d'arrière-plan ;
 * - écran de confidentialité dès que l'application quitte le premier plan (aperçu du sélecteur
 *   d'applications), que le verrou soit activé ou non.
 * Les deux sont rendus dans leur propre Modal, en dernier : ils couvrent aussi les fiches ouvertes.
 * Échec fermé : si l'option est activée, une erreur de vérification garde l'application verrouillée.
 */
export function BiometricProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(isWeb);
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [issue, setIssue] = useState<LockIssue>(null);
  const enabledRef = useRef(false);
  const lockedRef = useRef(false);
  const backgroundSince = useRef<number | null>(null);
  const authenticating = useRef(false);

  const lock = useCallback((value: boolean) => {
    lockedRef.current = value;
    setLocked(value);
  }, []);

  const unlock = useCallback(async () => {
    if (authenticating.current) return;
    authenticating.current = true;
    setIssue(null);
    try {
      let biometrics: boolean;
      let level: LocalAuthentication.SecurityLevel;
      try {
        [biometrics, level] = await Promise.all([
          biometricAvailable(),
          LocalAuthentication.getEnrolledLevelAsync(),
        ]);
      } catch {
        setIssue("check-failed");
        return;
      }
      setSupported(biometrics);
      // Biométrie retirée entre-temps : le verrou reste, le code de l'appareil prend le relais.
      if (!biometrics && level === LocalAuthentication.SecurityLevel.NONE) {
        setIssue("no-device-security");
        return;
      }
      const ok = await authenticate(
        biometrics ? "Déverrouille Krab Finance" : "Saisis le code de ton appareil",
      );
      if (ok) lock(false);
      else setIssue("auth-failed");
    } catch {
      setIssue("check-failed");
    } finally {
      authenticating.current = false;
    }
  }, [lock]);

  useEffect(() => {
    if (isWeb) return;
    let cancelled = false;
    void (async () => {
      const [available, stored] = await Promise.all([
        biometricAvailableSafe(),
        getItem(STORAGE_KEYS.biometricEnabled).catch(() => null),
      ]);
      if (cancelled) return;
      // L'option activée suffit à verrouiller, même si la biométrie a disparu (échec fermé).
      const on = stored === "1";
      setSupported(available);
      setEnabledState(on);
      enabledRef.current = on;
      lock(on);
      setReady(true);
      if (on) void unlock();
    })();
    return () => {
      cancelled = true;
    };
  }, [lock, unlock]);

  useEffect(() => {
    if (isWeb) return;
    const sub = AppState.addEventListener("change", (state: AppStateStatus) => {
      if (state === "inactive" || state === "background") {
        // Masque le contenu avant la capture du sélecteur d'applications.
        setPrivacy(true);
        if (state === "background") backgroundSince.current ??= Date.now();
        return;
      }
      if (state !== "active") return;
      const since = backgroundSince.current;
      backgroundSince.current = null;
      // Verrouillage synchrone, avant toute opération asynchrone : rien n'est montré entre-temps.
      if (enabledRef.current && since !== null && Date.now() - since >= LOCK_AFTER_MS) lock(true);
      setPrivacy(false);
      // Invite relancée au retour d'arrière-plan. Pas après un simple « inactive » : l'invite
      // biométrique elle-même provoque ce passage sur iOS (sinon boucle après « Annuler »).
      if (lockedRef.current && since !== null) void unlock();
    });
    return () => sub.remove();
  }, [lock, unlock]);

  const setEnabled = useCallback(async (value: boolean) => {
    if (value) {
      if (!(await biometricAvailableSafe())) return false;
      if (!(await authenticate("Confirme pour activer le verrouillage"))) return false;
    }
    await setItem(STORAGE_KEYS.biometricEnabled, value ? "1" : null);
    enabledRef.current = value;
    setEnabledState(value);
    return value;
  }, []);

  const signOut = useCallback(async () => {
    await signOutAndCleanUp({
      queryClient,
      disableBiometric: async () => {
        await setItem(STORAGE_KEYS.biometricEnabled, null);
        enabledRef.current = false;
        setEnabledState(false);
      },
    });
    lock(false);
  }, [queryClient, lock]);

  const value = useMemo(
    () => ({ supported, enabled, setEnabled }),
    [supported, enabled, setEnabled],
  );

  const showLock = !ready || locked;
  const covered = showLock || privacy;

  return (
    <BiometricContext.Provider value={value}>
      <View
        style={styles.flex}
        importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={covered}
      >
        {children}
      </View>
      {covered ? (
        <Modal
          visible
          transparent={false}
          animationType="none"
          presentationStyle="fullScreen"
          statusBarTranslucent
          onRequestClose={() => undefined}
        >
          {showLock ? (
            <LockScreen
              pending={!ready}
              issue={issue}
              onUnlock={() => void unlock()}
              onSignOut={() => void signOut()}
            />
          ) : (
            <PrivacyScreen />
          )}
        </Modal>
      ) : null}
    </BiometricContext.Provider>
  );
}

function Logo() {
  const c = useTheme();
  return (
    <View style={styles.logoBox} accessible accessibilityLabel="Krab Finance">
      <View style={[styles.logoMark, { backgroundColor: c.primary }]}>
        <Text style={[styles.logoLetter, { color: c.primaryText }]}>K</Text>
      </View>
      <Text style={[styles.logoText, { color: c.text }]}>Krab Finance</Text>
    </View>
  );
}

/** Vue opaque affichée hors premier plan : aucun montant visible dans le sélecteur d'applications. */
function PrivacyScreen() {
  const c = useTheme();
  return (
    <View style={[styles.cover, { backgroundColor: c.background }]} testID="ecran-confidentialite">
      <Logo />
    </View>
  );
}

const ISSUE_MESSAGES: Record<Exclude<LockIssue, null>, string> = {
  "check-failed": "La vérification de sécurité a échoué. Réessaie.",
  "no-device-security":
    "Aucune biométrie ni code n'est configuré sur cet appareil. Configure un code dans les réglages du téléphone, ou déconnecte-toi.",
  "auth-failed": "Authentification annulée ou refusée.",
};

function LockScreen({
  pending,
  issue,
  onUnlock,
  onSignOut,
}: {
  pending: boolean;
  issue: LockIssue;
  onUnlock: () => void;
  onSignOut: () => void;
}) {
  const c = useTheme();
  return (
    <View
      style={[styles.cover, styles.lock, { backgroundColor: c.background }]}
      accessibilityViewIsModal
      testID="ecran-verrouille"
    >
      <Logo />
      {pending ? null : (
        <>
          <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
            Krab Finance est verrouillé
          </Text>
          <Text style={[styles.text, { color: c.textMuted }]}>
            Utilise ta biométrie ou le code de ton appareil pour accéder à tes comptes.
          </Text>
          {issue ? (
            <Text
              style={[styles.text, { color: c.warning }]}
              accessibilityRole="alert"
              testID="verrou-probleme"
            >
              {ISSUE_MESSAGES[issue]}
            </Text>
          ) : null}
          <Button
            label={issue === "check-failed" ? "Réessayer" : "Déverrouiller"}
            onPress={onUnlock}
            testID="deverrouiller"
          />
          <Button
            label="Se déconnecter"
            variant="ghost"
            onPress={onSignOut}
            accessibilityHint="Ferme la session ; il faudra se reconnecter avec ton mot de passe"
            testID="verrou-deconnexion"
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cover: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing[6] },
  lock: { alignItems: "stretch", gap: spacing[4] },
  logoBox: { alignItems: "center", gap: spacing[3] },
  logoMark: {
    width: 72,
    height: 72,
    borderRadius: radius.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  logoLetter: { fontSize: 40, fontWeight: "800" },
  logoText: { fontSize: fontSize.lg, fontWeight: "700" },
  title: { fontSize: fontSize.xl, fontWeight: "700", textAlign: "center" },
  text: { fontSize: fontSize.base, textAlign: "center" },
});
