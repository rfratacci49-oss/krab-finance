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
  login: { windowMs: 5_000, max: 3 },
  export: { windowMs: 1_000, max: 2 },
  widget: { windowMs: 1_000, max: 2 },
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

  it("borne la mémoire : balaie les clés échues, puis évince la moins récemment utilisée", () => {
    const c = clock();
    const rl = createRateLimiter({ ...config, maxKeys: 3 }, c.now);
    rl.hit("a", "query");
    rl.hit("b", "query");
    rl.hit("c", "query");
    rl.hit("a", "query"); // « a » redevient la plus récente
    rl.hit("d", "query"); // table pleine, rien d'échu : « b » est évincée
    expect(rl.size()).toBe(3);
    rl.hit("a", "query"); // 3e appel
    expect(rl.hit("a", "query").allowed).toBe(true); // 4e appel : « a » a gardé son compteur
    expect(rl.hit("a", "query").allowed).toBe(false);
    c.advance(5_000); // tout est échu : le balayage libère la place sans éviction
    rl.hit("e", "query");
    expect(rl.size()).toBe(1);
    for (let i = 0; i < 100_000; i++) rl.hit(`ip:${i}`, "query");
    expect(rl.size()).toBe(3);
  });

  it("limite les tentatives de connexion par email séparément", () => {
    const rl = createRateLimiter(config, clock().now);
    for (let i = 0; i < 3; i++) expect(rl.hit("email:x", "login").allowed).toBe(true);
    expect(rl.hit("email:x", "login").allowed).toBe(false);
    expect(rl.hit("email:y", "login").allowed).toBe(true);
    expect(rl.hit("email:x", "query").allowed).toBe(true);
  });
});
