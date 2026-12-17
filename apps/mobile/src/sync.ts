import { focusManager, onlineManager } from "@tanstack/react-query";
import * as Network from "expo-network";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

let installed = false;

/**
 * Branche React Query sur le cycle de vie de l'application (US-8.6) :
 * - retour au premier plan → les requêtes périmées sont rafraîchies ;
 * - perte de réseau → les requêtes sont suspendues puis relancées au retour de la connexion.
 * Sur le Web, React Query écoute déjà `visibilitychange` et `online` / `offline`.
 */
export function installReactQuerySync() {
  if (installed || Platform.OS === "web") return;
  installed = true;

  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (state) => setFocused(state === "active"));
    return () => sub.remove();
  });

  onlineManager.setEventListener((setOnline) => {
    void Network.getNetworkStateAsync().then((s) => setOnline(s.isConnected !== false));
    const sub = Network.addNetworkStateListener((s) => setOnline(s.isConnected !== false));
    return () => sub.remove();
  });
}

/** Vrai tant que l'appareil est connecté (selon React Query). */
export function useIsOnline() {
  return useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
    () => true,
  );
}
