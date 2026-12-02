import { randomBytes, createHash, randomInt } from "node:crypto";

/** Code d'affichage d'un arbre à partir de l'ID de la base : 12 → AC-0012 */
export function treeCode(id: number): string {
  return `AC-${String(id).padStart(4, "0")}`;
}

/** Retrouve l'ID depuis « AC-0012 », « ac12 » ou « 12 ». */
export function parseTreeCode(code: string): number | null {
  const m = /^(?:ac-?)?0*(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}

/** Jeton aléatoire non devinable (URL-safe). */
export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Code de connexion collégien : 6 chiffres. */
export function randomStudentCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * Normalise un numéro WhatsApp au format international sans « + ».
 * Les numéros mauritaniens à 8 chiffres reçoivent l'indicatif 222.
 * Retourne null si le numéro est invalide.
 */
export function normalizeWhatsapp(input: string, defaultCountry = "222"): string | null {
  let d = input.replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  if (!/^\d+$/.test(d)) return null;
  if (d.length === 8) d = defaultCountry + d;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

/** Prénom + initiale du nom — seul affichage autorisé hors console. */
export function publicName(firstName: string, lastName?: string | null): string {
  const initial = lastName?.trim()?.[0];
  return initial ? `${firstName} ${initial.toUpperCase()}.` : firstName;
}
