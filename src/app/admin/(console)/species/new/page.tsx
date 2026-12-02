import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { translator } from "@/lib/i18n/core";
import { CoreCard, CorePageHeader } from "@/components/admin/core-ui";
import { SpeciesForm } from "../SpeciesForm";
import { createSpeciesAction } from "../actions";

export default async function NewSpeciesPage() {
  await requireStaff("admin");
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  return (
    <div className="mx-auto max-w-3xl">
      <CorePageHeader title={t("speciesNew")} back={{ href: "/admin/species", label: c("back") }} />
      <CoreCard>
        <SpeciesForm
          lang={lang}
          initial={{ nameFr: "", nameAr: "", waterLiters: "", intervalDaysHot: "", intervalDaysCool: "", co2KgPerYear: 0, active: true }}
          action={createSpeciesAction}
        />
      </CoreCard>
    </div>
  );
}
