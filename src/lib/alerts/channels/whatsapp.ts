import "server-only";

/**
 * Envoi WhatsApp via WAHA. CONTRAT STABLE utilisé par la console (codes de connexion)
 * et par le moteur d'alertes.
 *
 * Requête WAHA : POST {WAHA_URL}/api/sendText
 *   en-tête  X-Api-Key: {WAHA_API_KEY}
 *   corps    { session, chatId: "<numéro>@c.us", text }
 *
 * La fonction ne lève JAMAIS d'exception : tout problème est renvoyé dans `error`.
 * Codes d'erreur :
 *   - not_configured        WAHA_URL vide
 *   - invalid_number        numéro vide ou non numérique
 *   - timeout               pas de réponse en 15 s (le message a PU partir)
 *   - network:<détail>      WAHA injoignable (le message n'est PAS parti)
 *   - http_<code>:<détail>  WAHA a répondu une erreur
 *
 * @param to numéro international sans « + » (ex. 22244000000)
 * @param text message (FR + AR)
 */
export type SendResult = { ok: true } | { ok: false; error: string };

/** Délai maximal d'un appel à WAHA. */
const TIMEOUT_MS = 15_000;

export async function sendWhatsapp(to: string, text: string): Promise<SendResult> {
  const base = (process.env.WAHA_URL ?? "").trim().replace(/\/+$/, "");
  if (!base) return { ok: false, error: "not_configured" };

  const number = (to ?? "").replace(/\D/g, "");
  if (number.length < 8) return { ok: false, error: "invalid_number" };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiKey = (process.env.WAHA_API_KEY ?? "").trim();
  if (apiKey) headers["X-Api-Key"] = apiKey;

  try {
    const res = await fetch(`${base}/api/sendText`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        session: process.env.WAHA_SESSION?.trim() || "default",
        chatId: `${number}@c.us`,
        text,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.ok) return { ok: true };
    let detail = "";
    try {
      detail = (await res.text()).slice(0, 200);
    } catch {
      // corps illisible : on garde seulement le code HTTP
    }
    return { ok: false, error: `http_${res.status}:${detail}` };
  } catch (e) {
    const err = e as { name?: string; message?: string; cause?: { code?: string } };
    if (err?.name === "TimeoutError" || err?.name === "AbortError") return { ok: false, error: "timeout" };
    const code = err?.cause?.code ?? err?.message ?? "unknown";
    return { ok: false, error: `network:${String(code).slice(0, 120)}` };
  }
}

/**
 * Erreur « de transport » : WAHA n'est pas configuré ou injoignable, le message
 * n'est certainement pas parti. Le moteur la traite comme un report (nouvel essai
 * à la prochaine exécution) et ne la compte PAS comme un échec du destinataire.
 */
export function isTransportError(error: string): boolean {
  return error === "not_configured" || error.startsWith("network:");
}
