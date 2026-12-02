import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { SendResult } from "./whatsapp";

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // 465 = TLS direct ; 587 = STARTTLS
    auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

/** Envoie un e-mail (texte + HTML facultatif). Ne lève jamais d'exception. */
export async function sendEmail(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
  const t = getTransporter();
  if (!t) return { ok: false, error: "not_configured" };
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim(),
      to,
      subject,
      text,
      html,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `smtp:${String((e as Error).message ?? e).slice(0, 200)}` };
  }
}
