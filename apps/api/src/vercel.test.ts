import { describe, expect, it } from "vitest";
import { vercelRemoteAddress } from "./vercel";

const ctx = (headers: Record<string, string>) => ({
  req: { header: (name: string) => headers[name.toLowerCase()] },
});

describe("vercelRemoteAddress", () => {
  it("lit X-Real-IP sur Vercel", () => {
    expect(vercelRemoteAddress(ctx({ "x-real-ip": "203.0.113.9" }) as never, "1")).toBe(
      "203.0.113.9",
    );
  });

  it("normalise une IPv4 vue en IPv6", () => {
    expect(vercelRemoteAddress(ctx({ "x-real-ip": "::ffff:203.0.113.9" }) as never, "1")).toBe(
      "203.0.113.9",
    );
  });

  it("ignore l'en-tête hors Vercel (falsifiable)", () => {
    expect(vercelRemoteAddress(ctx({ "x-real-ip": "203.0.113.9" }) as never, undefined)).toBeNull();
  });

  it("rejette une valeur absente ou invalide", () => {
    expect(vercelRemoteAddress(ctx({}) as never, "1")).toBeNull();
    expect(vercelRemoteAddress(ctx({ "x-real-ip": "1.2.3.4, 5.6.7.8" }) as never, "1")).toBeNull();
  });
});
