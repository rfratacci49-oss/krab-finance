import { describe, expect, it } from "vitest";
import { createProxyMatcher, normalizeIp, rateLimitIpKey, resolveClientIp } from "./client-ip";
import { isValidProxyEntry, loadEnv } from "./env";

describe("resolveClientIp", () => {
  const none = createProxyMatcher([]);
  const proxies = createProxyMatcher(["10.0.0.1", "10.0.1.0/24", "fd00::/64"]);

  it("sans proxy de confiance : adresse TCP, X-Forwarded-For ignoré", () => {
    expect(
      resolveClientIp({
        remoteAddress: "198.51.100.7",
        forwardedFor: "203.0.113.9",
        isTrustedProxy: none,
      }),
    ).toBe("198.51.100.7");
  });

  it("connexion directe d'un client alors que des proxys sont déclarés : en-tête ignoré", () => {
    expect(
      resolveClientIp({
        remoteAddress: "198.51.100.7",
        forwardedFor: "203.0.113.9",
        isTrustedProxy: proxies,
      }),
    ).toBe("198.51.100.7");
  });

  it("derrière un proxy : première adresse non fiable en partant de la droite", () => {
    expect(
      resolveClientIp({
        remoteAddress: "10.0.0.1",
        forwardedFor: "1.2.3.4, 203.0.113.9, 10.0.1.17",
        isTrustedProxy: proxies,
      }),
    ).toBe("203.0.113.9");
  });

  it("derrière un proxy : valeur invalide ou en-tête absent → dernière adresse sûre", () => {
    expect(
      resolveClientIp({
        remoteAddress: "10.0.0.1",
        forwardedFor: "pas-une-ip",
        isTrustedProxy: proxies,
      }),
    ).toBe("10.0.0.1");
    expect(
      resolveClientIp({ remoteAddress: "10.0.0.1", forwardedFor: null, isTrustedProxy: proxies }),
    ).toBe("10.0.0.1");
  });

  it("IPv4 vue par un socket IPv6 ; adresse inconnue", () => {
    expect(normalizeIp("::FFFF:192.0.2.1")).toBe("192.0.2.1");
    expect(
      resolveClientIp({
        remoteAddress: "::ffff:10.0.0.1",
        forwardedFor: "192.0.2.1",
        isTrustedProxy: proxies,
      }),
    ).toBe("192.0.2.1");
    expect(
      resolveClientIp({ remoteAddress: undefined, forwardedFor: "1.2.3.4", isTrustedProxy: none }),
    ).toBeNull();
  });
});

describe("rateLimitIpKey", () => {
  it("regroupe IPv6 par /64, laisse IPv4 intact", () => {
    expect(rateLimitIpKey("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(rateLimitIpKey("2001:db8:1:2:bbbb:cccc:dddd:eeee")).toBe("2001:db8:1:2::/64");
    expect(rateLimitIpKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(rateLimitIpKey("198.51.100.7")).toBe("198.51.100.7");
  });
});

describe("TRUSTED_PROXIES", () => {
  it("valide adresses et plages CIDR", () => {
    expect(isValidProxyEntry("10.0.0.1")).toBe(true);
    expect(isValidProxyEntry("10.0.0.0/8")).toBe(true);
    expect(isValidProxyEntry("fd00::/64")).toBe(true);
    expect(isValidProxyEntry("10.0.0.0/33")).toBe(false);
    expect(isValidProxyEntry("example.com")).toBe(false);
    expect(isValidProxyEntry("10.0.0.1/8/1")).toBe(false);
  });

  it("est vide par défaut et refuse une valeur invalide au démarrage", () => {
    const base = {
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      BETTER_AUTH_SECRET: "x".repeat(32),
      NODE_ENV: "test",
    };
    const env = loadEnv(base);
    expect(env.TRUSTED_PROXIES).toEqual([]);
    expect(env.DB_STATEMENT_TIMEOUT_MS).toBe(10_000);
    expect(
      loadEnv({ ...base, TRUSTED_PROXIES: " 10.0.0.5, 10.0.1.0/24 " }).TRUSTED_PROXIES,
    ).toEqual(["10.0.0.5", "10.0.1.0/24"]);
    expect(() => loadEnv({ ...base, TRUSTED_PROXIES: "0.0.0.0/abc" })).toThrow(/TRUSTED_PROXIES/);
  });
});
