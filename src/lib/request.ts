import "server-only";
import { headers } from "next/headers";

/**
 * Adresse IP du client, non falsifiable derrière Nginx (audit F-01).
 * Nginx fixe `X-Real-IP` = $remote_addr ; à défaut on prend la DERNIÈRE
 * adresse de X-Forwarded-For (celle ajoutée par notre proxy), jamais la première.
 */
export function ipFromHeaders(h: Headers): string {
  const real = h.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1].slice(0, 64);
  }
  return "unknown";
}

export async function clientIp(): Promise<string> {
  return ipFromHeaders(await headers());
}

/**
 * Protection CSRF des routes /api appelées par la PWA (audit F-10) :
 * accepte seulement les requêtes du même site (Sec-Fetch-Site) ou, si l'en-tête
 * manque, celles dont l'Origin correspond à APP_URL.
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const app = process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
    return origin === app || origin === new URL(req.url).origin;
  } catch {
    return false;
  }
}
