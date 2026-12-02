import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { common } from "@/lib/i18n/dict/common";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import { PeopleUserFields } from "@/components/admin/PeopleUserFields";
import { PeopleCard, PeoplePageHeader, peopleBtnGhost, peopleInput, peopleLabel } from "@/components/admin/PeopleUi";
import { resetUserPasswordAction, updateUserAction } from "../actions";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("super_admin");
  const { t, lang } = await getT(adminPeople);
  const c = translator(common, lang);
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound();

  const [u] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.id, id)).limit(1);
  if (!u) notFound();
  const [links, schools] = await Promise.all([
    db.select().from(schema.staffSchools).where(eq(schema.staffSchools.staffId, id)),
    db.select({ id: schema.schools.id, nameFr: schema.schools.nameFr, nameAr: schema.schools.nameAr }).from(schema.schools).orderBy(asc(schema.schools.nameFr)),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PeoplePageHeader title={u.name} actions={<Link href="/admin/users" className={peopleBtnGhost}>{t("backToList")}</Link>} />
      <PeopleCard>
        <PeopleActionForm action={updateUserAction} lang={lang} submitLabel={c("save")} testId="user-edit-form">
          <input type="hidden" name="id" value={u.id} />
          <PeopleUserFields lang={lang} schools={schools}
            values={{ ...u, schoolIds: links.map((l) => l.schoolId) }} />
        </PeopleActionForm>
      </PeopleCard>
      <PeopleCard title={t("resetPassword")}>
        <PeopleActionForm action={resetUserPasswordAction} lang={lang} submitLabel={t("resetPassword")} resetOnSuccess>
          <input type="hidden" name="id" value={u.id} />
          <label className="block max-w-sm">
            <span className={peopleLabel}>{t("newPassword")}</span>
            <input name="password" type="password" required minLength={10} autoComplete="new-password" dir="ltr" className={peopleInput} />
            <span className="mt-1 block text-xs text-gray-500">{t("passwordHint")}</span>
          </label>
        </PeopleActionForm>
      </PeopleCard>
    </div>
  );
}
