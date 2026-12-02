/**
 * Valide le contenu d'un QR code scanné : seule une adresse `<APP_URL>/t/<jeton>`
 * (ou l'adresse de ce site, ou un chemin `/t/<jeton>`) est acceptée.
 * Retourne le chemin interne à ouvrir, ou null.
 */
export function qrTarget(text: string, appUrl: string, currentOrigin?: string): string | null {
  const raw = text.trim();
  const path = /^\/t\/([A-Za-z0-9_-]{1,64})\/?$/;
  const direct = path.exec(raw);
  if (direct) return `/t/${direct[1]}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const allowed = new Set<string>();
  try {
    if (appUrl) allowed.add(new URL(appUrl).origin);
  } catch {
    // APP_URL mal renseignée : on se contente de l'origine courante
  }
  if (currentOrigin) allowed.add(currentOrigin);
  if (!allowed.has(url.origin)) return null;
  const m = path.exec(url.pathname);
  return m ? `/t/${m[1]}` : null;
}
