import Link from "next/link";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { visibleSchools } from "@/lib/people/server";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import { PeopleStudentFields } from "@/components/admin/PeopleStudentFields";
import { PeopleCard, PeopleEmpty, PeoplePageHeader, peopleBtnGhost } from "@/components/admin/PeopleUi";
import { createStudentAction } from "../actions";

export default async function NewStudentPage() {
  const u = await requireStaff("team");
  const { t, lang } = await getT(adminPeople);
  const schools = await visibleSchools(u);

  return (
    <div className="mx-auto max-w-3xl">
      <PeoplePageHeader title={t("newStudent")}
        actions={<Link href="/admin/students" className={peopleBtnGhost}>{t("backToList")}</Link>} />
      {schools.length === 0 ? (
        <PeopleEmpty>{t("noSchool")}</PeopleEmpty>
      ) : (
        <PeopleCard>
          <PeopleActionForm action={createStudentAction} lang={lang} submitLabel={t("createStudent")} resetOnSuccess
            successHref="/admin/students/{id}" successHrefLabel={t("openStudent")} testId="student-create-form">
            <PeopleStudentFields lang={lang} schools={schools} />
          </PeopleActionForm>
        </PeopleCard>
      )}
    </div>
  );
}
