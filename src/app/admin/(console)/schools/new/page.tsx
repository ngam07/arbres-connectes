import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { pick, translator } from "@/lib/i18n/core";
import { CoreCard, CorePageHeader } from "@/components/admin/core-ui";
import { SchoolForm } from "../SchoolForm";
import { createSchoolAction } from "../actions";

export default async function NewSchoolPage() {
  await requireStaff("admin");
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  const cities = await db.select().from(schema.cities).orderBy(asc(schema.cities.nameFr));
  return (
    <div className="mx-auto max-w-3xl">
      <CorePageHeader title={t("schoolNew")} back={{ href: "/admin/schools", label: c("back") }} />
      <CoreCard>
        <SchoolForm
          lang={lang}
          cities={cities.map((x) => ({ id: x.id, name: pick(lang, x.nameFr, x.nameAr), lat: x.lat, lng: x.lng }))}
          initial={{ nameFr: "", nameAr: "", cityId: cities[0]?.id ?? null, lat: null, lng: null, active: true }}
          action={createSchoolAction}
        />
      </CoreCard>
    </div>
  );
}
