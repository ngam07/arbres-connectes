import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminCore } from "@/lib/i18n/dict/admin-core";
import { common } from "@/lib/i18n/dict/common";
import { pick, translator } from "@/lib/i18n/core";
import { intParam } from "@/lib/admin-core/scope";
import { CoreCard, CorePageHeader } from "@/components/admin/core-ui";
import { SpeciesForm } from "../SpeciesForm";
import { updateSpeciesAction } from "../actions";

export default async function EditSpeciesPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff("admin");
  const id = intParam((await params).id);
  if (!id) notFound();
  const [s] = await db.select().from(schema.species).where(eq(schema.species.id, id)).limit(1);
  if (!s) notFound();
  const { t, lang } = await getT(adminCore);
  const c = translator(common, lang);
  return (
    <div className="mx-auto max-w-3xl">
      <CorePageHeader title={t("speciesEdit")} subtitle={pick(lang, s.nameFr, s.nameAr)} back={{ href: "/admin/species", label: c("back") }} />
      <CoreCard>
        <SpeciesForm lang={lang} initial={{ ...s }} action={updateSpeciesAction} />
      </CoreCard>
    </div>
  );
}
