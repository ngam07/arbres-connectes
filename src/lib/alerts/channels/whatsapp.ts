import "server-only";

/**
 * Envoi WhatsApp via WAHA. CONTRAT STABLE utilisé par la console (codes de connexion)
 * et par le moteur d'alertes. Implémentation : issue #10.
 *
 * @param to numéro international sans « + » (ex. 22244000000)
 * @param text message (FR + AR)
 */
export type SendResult = { ok: true } | { ok: false; error: string };

export async function sendWhatsapp(to: string, text: string): Promise<SendResult> {
  void to;
  void text;
  return { ok: false, error: "not_implemented" };
}
