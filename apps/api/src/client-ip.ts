/**
 * Identification de l'adresse du client (audit C1).
 *
 * Règle : l'adresse de la connexion TCP fait foi. X-Forwarded-For n'est lu que si cette connexion
 * provient d'un proxy inverse de confiance déclaré dans TRUSTED_PROXIES ; la chaîne est alors
 * parcourue de droite à gauche en sautant les proxys de confiance, et la première adresse qui n'en
 * est pas un est celle du client (les valeurs plus à gauche sont fournies par le client, donc
 * falsifiables).
 *
 * L'adresse retenue est transmise à Better Auth dans un en-tête interne (CLIENT_IP_HEADER, auth.ts),
 * toujours réécrit par l'API : une valeur envoyée par le client est supprimée.
 *
 * Module Node (node:net) : ne pas l'importer depuis un fichier atteint par le type AppRouter
 * (router.ts, trpc.ts, auth.ts, env.ts), que les clients web et mobile vérifient aussi.
 */
import { BlockList, isIP } from "node:net";

/** « ::ffff:192.0.2.1 » (IPv4 vue par un socket IPv6) → « 192.0.2.1 ». */
export function normalizeIp(ip: string): string {
  const trimmed = ip.trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  return mapped ? mapped[1]! : trimmed.toLowerCase();
}

export type ProxyMatcher = (ip: string) => boolean;

export function createProxyMatcher(entries: string[]): ProxyMatcher {
  if (entries.length === 0) return () => false;
  const list = new BlockList();
  for (const entry of entries) {
    const [raw, prefix] = entry.split("/");
    const address = normalizeIp(raw!);
    const type = isIP(address) === 4 ? "ipv4" : "ipv6";
    if (prefix === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(prefix), type);
  }
  return (ip) => {
    const address = normalizeIp(ip);
    const family = isIP(address);
    if (family === 0) return false;
    return list.check(address, family === 4 ? "ipv4" : "ipv6");
  };
}

/**
 * Adresse du client à partir de la connexion TCP et, derrière un proxy de confiance seulement, de
 * X-Forwarded-For. `null` si l'adresse de connexion est inconnue (hors serveur Node).
 */
export function resolveClientIp({
  remoteAddress,
  forwardedFor,
  isTrustedProxy,
}: {
  remoteAddress: string | null | undefined;
  forwardedFor: string | null | undefined;
  isTrustedProxy: ProxyMatcher;
}): string | null {
  if (!remoteAddress || isIP(normalizeIp(remoteAddress)) === 0) return null;
  const remote = normalizeIp(remoteAddress);
  if (!isTrustedProxy(remote) || !forwardedFor) return remote;
  const hops = forwardedFor
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  let client = remote;
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = normalizeIp(hops[i]!);
    // Valeur invalide : la chaîne n'est plus fiable, on garde la dernière adresse sûre.
    if (isIP(hop) === 0) return client;
    client = hop;
    if (!isTrustedProxy(hop)) return hop;
  }
  return client; // uniquement des proxys de confiance : le plus à gauche
}

/** Clé de limitation : IPv6 regroupée par /64 (un abonné dispose en général d'un /64 entier). */
export function rateLimitIpKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const [head = "", tail] = ip.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? headGroups
      : [
          ...headGroups,
          ...Array(8 - headGroups.length - tailGroups.length).fill("0"),
          ...tailGroups,
        ];
  const prefix = groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(":");
  return `${prefix}::/64`;
}
