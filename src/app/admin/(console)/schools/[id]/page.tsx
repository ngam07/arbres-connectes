import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { pick, translator } from "@/lib/i18n/core";
import { intParam } from "@/lib/admin-core/scope";
import { CoreCard, CorePageHeader } from "@/components/admin/core-ui";
import { SchoolForm } from "../SchoolForm";
import { updateSchoolAction } from "../actions";

export default async function EditSchoolPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("admin");
  const id = intParam((await params).id);
  if (!id) notFound();
  const [school] = await db.select().from(schema.schools).where(eq(schema.schools.id, id)).limit(1);
  if (!school) notFound();
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  const cities = await db.select().from(schema.cities).orderBy(asc(schema.cities.nameFr));
  return (
    <div className="mx-auto max-w-3xl">
      <CorePageHeader
        title={t("schoolEdit")}
        subtitle={pick(lang, school.nameFr, school.nameAr)}
        back={{ href: "/admin/schools", label: c("back") }}
      />
      <CoreCard>
        <SchoolForm
          lang={lang}
          cities={cities.map((x) => ({ id: x.id, name: pick(lang, x.nameFr, x.nameAr), lat: x.lat, lng: x.lng }))}
          initial={{ ...school }}
          action={updateSchoolAction}
        />
      </CoreCard>
    </div>
  );
}
