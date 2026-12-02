import "server-only";
import bcrypt from "bcryptjs";

const ROUNDS = 12;

export function hashSecret(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export function verifySecret(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Hash factice : évite de révéler par le temps de réponse qu'un compte n'existe pas. */
const DUMMY = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO5QnS3DcZQh7nqGmR4Z7k5n2c4o2Hq3e";
export async function burnTime(plain: string) {
  await bcrypt.compare(plain, DUMMY).catch(() => false);
}

/** Règle minimale des mots de passe de la console. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "password_too_short";
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return "password_needs_letters_digits";
  return null;
}
