// API embarquée (hébergement Vercel, même domaine que le site) : voir docs/deploiement.md.
// En local, l'API tourne à part (pnpm dev, port 3001) et cette route n'est pas appelée.
import { handleApiRequest } from "@krab/api/vercel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleApiRequest(request);
export const POST = GET;
export const OPTIONS = GET;
