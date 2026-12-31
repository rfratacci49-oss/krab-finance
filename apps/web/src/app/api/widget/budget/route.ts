// API embarquée (hébergement Vercel, même domaine que le site) : voir docs/deploiement.md.
// Lecture seule : GET uniquement, authentifié par un jeton de widget (apps/api/src/widget.ts).
import { handleApiRequest } from "@krab/api/vercel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request) => handleApiRequest(request);
