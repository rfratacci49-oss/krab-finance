import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

const config = {
  enabled: true,
  query: { windowMs: 1_000, max: 4 },
  mutation: { windowMs: 1_000, max: 2 },
};

describe("createRateLimiter (fenêtre glissante)", () => {
  it("autorise jusqu'au maximum puis refuse, avec un délai d'attente", () => {
    const c = clock();
    const rl = createRateLimiter(config, c.now);
    for (let i = 0; i < 4; i++) expect(rl.hit("user:a", "query").allowed).toBe(true);
    const refused = rl.hit("user:a", "query");
    expect(refused.allowed).toBe(false);
    if (!refused.allowed) expect(refused.retryAfterMs).toBeGreaterThan(0);
  });

  it("sépare les clés et les lectures des mutations", () => {
    const rl = createRateLimiter(config, clock().now);
    expect(rl.hit("user:a", "mutation").allowed).toBe(true);
    expect(rl.hit("user:a", "mutation").allowed).toBe(true);
    expect(rl.hit("user:a", "mutation").allowed).toBe(false);
    expect(rl.hit("user:a", "query").allowed).toBe(true);
    expect(rl.hit("user:b", "mutation").allowed).toBe(true);
  });

  it("glisse : pas de rafale à la frontière de deux fenêtres", () => {
    const c = clock(900); // fin de la fenêtre [0, 1000)
    const rl = createRateLimiter(config, c.now);
    for (let i = 0; i < 4; i++) expect(rl.hit("k", "query").allowed).toBe(true);
    c.advance(150); // t = 1050 : 95 % de la fenêtre précédente compte encore (3,8 appels)
    expect(rl.hit("k", "query").allowed).toBe(false);
    c.advance(700); // t = 1750 : 25 % → 1 appel estimé
    expect(rl.hit("k", "query").allowed).toBe(true);
    expect(rl.hit("k", "query").allowed).toBe(true);
    expect(rl.hit("k", "query").allowed).toBe(true);
    expect(rl.hit("k", "query").allowed).toBe(false);
  });

  it("repart de zéro après deux fenêtres", () => {
    const c = clock();
    const rl = createRateLimiter(config, c.now);
    for (let i = 0; i < 4; i++) rl.hit("k", "query");
    c.advance(2_500);
    for (let i = 0; i < 4; i++) expect(rl.hit("k", "query").allowed).toBe(true);
  });

  it("désactivée : laisse tout passer", () => {
    const rl = createRateLimiter({ ...config, enabled: false }, clock().now);
    for (let i = 0; i < 10; i++) expect(rl.hit("k", "mutation").allowed).toBe(true);
  });
});
