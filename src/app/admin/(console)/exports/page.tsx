import { requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import { PeopleCard, PeoplePageHeader, peopleBtn } from "@/components/admin/PeopleUi";

const ITEMS: { kind: string; title: PeopleKey; desc: PeopleKey; ext: string }[] = [
  { kind: "trees", title: "exTrees", desc: "exTreesDesc", ext: "xlsx" },
  { kind: "waterings", title: "exWaterings", desc: "exWateringsDesc", ext: "xlsx" },
  { kind: "photos", title: "exPhotos", desc: "exPhotosDesc", ext: "xlsx" },
  { kind: "students", title: "exStudents", desc: "exStudentsDesc", ext: "xlsx" },
  { kind: "scores", title: "exScores", desc: "exScoresDesc", ext: "xlsx" },
  { kind: "report", title: "exReport", desc: "exReportDesc", ext: "pdf" },
];

export default async function ExportsPage() {
  await requireStaff("admin");
  const { t } = await getT(adminPeople);
  return (
    <div className="mx-auto max-w-4xl">
      <PeoplePageHeader title={t("exportsTitle")} intro={t("exportsHelp")} />
      <div className="grid gap-4 sm:grid-cols-2">
        {ITEMS.map((it) => (
          <PeopleCard key={it.kind} title={t(it.title)} help={t(it.desc)}>
            {/* lien de téléchargement direct (pas de navigation client) */}
            <a href={`/api/admin/exports/${it.kind}`} download className={peopleBtn} data-testid={`export-${it.kind}`}>
              {t("download")} <span className="ms-1 text-xs uppercase opacity-80">{it.ext}</span>
            </a>
          </PeopleCard>
        ))}
      </div>
    </div>
  );
}
