import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  // @krab/api et @krab/db : API embarquée sous /api/auth et /trpc (hébergement Vercel, voir
  // docs/deploiement.md). Les autres paquets : code partagé de l'interface.
  transpilePackages: [
    "@krab/api",
    "@krab/db",
    "@krab/ui-web",
    "@krab/domain",
    "@krab/validation",
    "@krab/api-client",
    "@krab/design-tokens",
  ],
  poweredByHeader: false,
  // Content-Security-Policy : posée par src/proxy.ts (nonce par requête).
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};

export default config;
