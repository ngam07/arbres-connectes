import Link from "next/link";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate, pick, translator } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { adminShell } from "@/lib/i18n/dict/admin-shell";
import { getSettings } from "@/lib/settings";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import { PeopleUserFields } from "@/components/admin/PeopleUserFields";
import { PeopleBadge, PeopleCard, PeoplePageHeader, PeopleTable, peopleTd, peopleTh } from "@/components/admin/PeopleUi";
import { createUserAction } from "./actions";

export default async function UsersPage() {
  const me = await requireStaff("super_admin");
  const { t, lang } = await getT(adminPeople);
  const s = translator(adminShell, lang);
  const tz = (await getSettings()).timezone;

  const [users, links, schools] = await Promise.all([
    db.select().from(schema.staffUsers).orderBy(asc(schema.staffUsers.name)),
    db.select().from(schema.staffSchools),
    db.select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr }).from(schema.schools).orderBy(asc(schema.schools.nameFr)),
  ]);
  const schoolName = new Map(schools.map((x) => [x.id, pick(lang, x.nameFr, x.nameAr)]));
  const roleLabel = { super_admin: s("roleSuperAdmin"), admin: s("roleAdmin"), team: s("roleTeam") };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PeoplePageHeader title={t("usersTitle")} intro={t("usersIntro")} />
      <PeopleTable head={<>
        <th className={peopleTh}>{t("name")}</th>
        <th className={peopleTh}>{t("email")}</th>
        <th className={peopleTh}>{t("role")}</th>
        <th className={peopleTh}>{t("allowedSchools")}</th>
        <th className={peopleTh}>{t("lastSeen")}</th>
        <th className={peopleTh}>{t("status")}</th>
      </>}>
        {users.map((x) => (
          <tr key={x.id}>
            <td className={peopleTd}>
              <Link href={`/admin/users/${x.id}`} className="font-medium text-emerald-800 hover:underline">{x.name}</Link>
              {x.id === me.id && <span className="ms-1 text-xs text-gray-500">{t("you")}</span>}
            </td>
            <td className={peopleTd}><span dir="ltr">{x.email}</span></td>
            <td className={peopleTd}>{roleLabel[x.role]}</td>
            <td className={peopleTd}>
              {x.role === "team"
                ? links.filter((l) => l.staffId === x.id).map((l) => schoolName.get(l.schoolId)).join(", ") || "—"
                : t("schoolsAll")}
            </td>
            <td className={peopleTd}>{x.lastLoginAt ? formatDate(x.lastLoginAt, lang, true, tz) : t("never")}</td>
            <td className={peopleTd}>
              {x.active ? <PeopleBadge tone="green">{t("active")}</PeopleBadge> : <PeopleBadge>{t("inactive")}</PeopleBadge>}
            </td>
          </tr>
        ))}
      </PeopleTable>

      <PeopleCard title={t("newUser")}>
        <PeopleActionForm action={createUserAction} lang={lang} submitLabel={t("createUser")} resetOnSuccess testId="user-create-form">
          <PeopleUserFields lang={lang} schools={schools} withPassword />
        </PeopleActionForm>
      </PeopleCard>
    </div>
  );
}
