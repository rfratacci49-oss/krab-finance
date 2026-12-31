import { type NextRequest, NextResponse } from "next/server";
import { API_URL } from "@/lib/env";
import { EXPIRED_QUERY } from "@/lib/session";

/**
 * Proxy Next.js 16 (ex-`middleware.ts`) : exécuté avant chaque rendu de page.
 *
 * 1. Content-Security-Policy avec un nonce par requête (scripts Next/React, script de thème).
 *    Next lit le nonce dans l'en-tête de requête et l'applique à ses propres balises.
 * 2. Confort de navigation : redirection vers /connexion sans cookie de session, et inversement.
 *    Ce n'est PAS un contrôle d'accès : le cookie n'est pas vérifié ici, l'API reste la seule barrière.
 */

const isDev = process.env.NODE_ENV === "development";
/** `CSP_REPORT_ONLY=true` repasse la politique en mode observation (diagnostic en production). */
const reportOnly = process.env.CSP_REPORT_ONLY === "true";

const apiUrl = new URL(API_URL);

/** Pages accessibles sans session ; un utilisateur connecté y est renvoyé vers l'accueil. */
const AUTH_PAGES = ["/connexion", "/inscription"];

/** Cookie de session Better Auth (préfixe `__Secure-` quand l'API est en HTTPS). */
const SESSION_COOKIES = ["__Secure-better-auth.session_token", "better-auth.session_token"];

function buildCsp(nonce: string) {
  const directives = [
    "default-src 'self'",
    // 'strict-dynamic' : les scripts chargés par un script autorisé (chunks Next) le sont aussi.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Balises <style> : nonce. Attributs style="" (React, Recharts) : autorisés séparément.
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self' ${apiUrl.origin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(apiUrl.protocol === "https:" ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}

function hasSessionCookie(request: NextRequest) {
  return SESSION_COOKIES.some((name) => !!request.cookies.get(name)?.value);
}

/**
 * Le cookie est posé par l'API : le web ne le reçoit que s'ils partagent le même hôte
 * (le port n'isole pas les cookies). Sinon, on laisse la garde côté client faire le travail.
 */
function canSeeSessionCookie(request: NextRequest) {
  return request.nextUrl.hostname === apiUrl.hostname;
}

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (canSeeSessionCookie(request)) {
    const signedIn = hasSessionCookie(request);
    const isAuthPage = AUTH_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (!signedIn && !isAuthPage) {
      const url = request.nextUrl.clone();
      url.pathname = "/connexion";
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (signedIn && isAuthPage && searchParams.get(EXPIRED_QUERY.key) !== EXPIRED_QUERY.value) {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const header = reportOnly ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(header, csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(header, csp);
  return response;
}

export const config = {
  matcher: [
    // Tout sauf les fichiers statiques, l'optimiseur d'images, les fichiers avec extension et
    // l'API embarquée (/api/auth, /trpc et la seule adresse /api/widget/budget : hébergement Vercel),
    // qui répond elle-même en JSON.
    "/((?!_next/static|_next/image|api/auth/|api/widget/budget$|trpc/|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
