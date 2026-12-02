import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { readSession } from "./session";

export type StaffRole = "super_admin" | "admin" | "team";

export type StaffUser = {
  id: number;
  name: string;
  email: string;
  role: StaffRole;
  lang: "fr" | "ar";
  /** null = tous les collèges (admin, super admin) */
  schoolIds: number[] | null;
};

/** Utilisateur de la console connecté, ou null. Mise en cache par requête. */
export const getStaff = cache(async (): Promise<StaffUser | null> => {
  const s = await readSession("staff");
  if (!s) return null;
  const [u] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, s.subjectId)).limit(1);
  if (!u || !u.active) return null;
  let schoolIds: number[] | null = null;
  if (u.role === "team") {
    const rows = await db
      .select({ schoolId: schema.staffSchools.schoolId })
      .from(schema.staffSchools)
      .where(eq(schema.staffSchools.staffId, u.id));
    schoolIds = rows.map((r) => r.schoolId);
  }
  return { id: u.id, name: u.name, email: u.email, role: u.role, lang: u.lang, schoolIds };
});

const RANK: Record<StaffRole, number> = { team: 1, admin: 2, super_admin: 3 };

/**
 * À appeler au début de CHAQUE page, action serveur et route de la console.
 * Redirige vers la connexion si besoin ; refuse si le rôle est insuffisant.
 */
export async function requireStaff(minRole: StaffRole = "team"): Promise<StaffUser> {
  const u = await getStaff();
  if (!u) redirect("/admin/login");
  if (RANK[u.role] < RANK[minRole]) redirect("/admin?forbidden=1");
  return u;
}

/** Vrai si l'utilisateur peut agir sur ce collège. */
export function canAccessSchool(u: StaffUser, schoolId: number): boolean {
  return u.schoolIds === null || u.schoolIds.includes(schoolId);
}

export function assertSchool(u: StaffUser, schoolId: number) {
  if (!canAccessSchool(u, schoolId)) throw new Error("forbidden_school");
}

export type Student = {
  id: number;
  firstName: string;
  lastName: string;
  schoolId: number;
  lang: "fr" | "ar";
};

export const getStudent = cache(async (): Promise<Student | null> => {
  const s = await readSession("student");
  if (!s) return null;
  const [st] = await db.select().from(schema.students).where(eq(schema.students.id, s.subjectId)).limit(1);
  if (!st || !st.active) return null;
  return { id: st.id, firstName: st.firstName, lastName: st.lastName, schoolId: st.schoolId, lang: st.lang };
});

export async function requireStudent(): Promise<Student> {
  const st = await getStudent();
  if (!st) redirect("/app/login");
  return st;
}

/** Liste des collèges visibles par l'utilisateur (filtre SQL prêt à l'emploi). */
export function schoolFilter(u: StaffUser) {
  if (u.schoolIds === null) return undefined;
  // Liste vide → aucun collège : on filtre sur un id impossible.
  return inArray(schema.schools.id, u.schoolIds.length ? u.schoolIds : [-1]);
}
