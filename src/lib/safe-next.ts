/**
 * Destination après connexion : on n'accepte que des chemins internes de la PWA
 * (« /app/… » ou « /t/… ») pour éviter toute redirection ouverte.
 */
export function safeNext(next: unknown, fallback = "/app"): string {
  if (typeof next !== "string" || next.length > 300) return fallback;
  if (!(next.startsWith("/app/") || next.startsWith("/t/"))) return fallback;
  if (next.includes("//") || next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  return next;
}
