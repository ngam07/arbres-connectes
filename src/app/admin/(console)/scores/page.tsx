import Link from "next/link";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatNumber, pick } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { getSettings } from "@/lib/settings";
import { getStudentScores } from "@/lib/scores";
import { visibleSchools } from "@/lib/people/server";
import {
  PeopleEmpty, PeoplePageHeader, PeopleTable, firstParam, peopleBtnGhost, peopleInputInline, peopleTd, peopleTh,
} from "@/components/admin/PeopleUi";

/**
 * Classement des parrains (lecture seule). Le score récompense la régularité des arrosages
 * et les photos du mois ; il sert à désigner les gagnants des prix en fin de projet.
 * Un membre « team » ne voit que les collégiens de ses collèges.
 */
export default async function ScoresPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const u = await requireStaff("team");
  const { t, lang } = await getT(adminPeople);
  const s = await getSettings();
  const raw = Number(firstParam((await searchParams).school));
  const school = Number.isInteger(raw) && raw > 0 && canAccessSchool(u, raw) ? raw : undefined;

  const schools = await visibleSchools(u);
  const names = new Map(schools.map((x) => [x.id, pick(lang, x.nameFr, x.nameAr)]));
  const scope = school ? [school] : u.schoolIds === null ? null : u.schoolIds;
  const rows = await getStudentScores(scope, s);

  return (
    <div className="mx-auto max-w-6xl">
      <PeoplePageHeader title={t("scoresTitle")} intro={t("scoresHelp")} />

      <form className="mb-4 flex flex-wrap items-end gap-2" method="get">
        <select name="school" defaultValue={school ?? ""} className={peopleInputInline} aria-label={t("selectSchool")}>
          <option value="">{t("scoresAllSchools")}</option>
          {schools.map((x) => (
            <option key={x.id} value={x.id}>{pick(lang, x.nameFr, x.nameAr)}</option>
          ))}
        </select>
        <button className={peopleBtnGhost}>{t("scoresFilter")}</button>
      </form>

      {rows.length === 0 ? (
        <PeopleEmpty>{t("scoresEmpty")}</PeopleEmpty>
      ) : (
        <PeopleTable head={<>
          <th className={peopleTh}>{t("scoresRank")}</th>
          <th className={peopleTh}>{t("scoresStudent")}</th>
          <th className={peopleTh}>{t("colSchool")}</th>
          <th className={peopleTh}>{t("scoresWaterings")}</th>
          <th className={peopleTh}>{t("scoresOnTime")}</th>
          <th className={peopleTh}>{t("scoresRegularity")}</th>
          <th className={peopleTh}>{t("scoresPhotos")}</th>
          <th className={peopleTh}>{t("scoresPoints")}</th>
        </>}>
          {rows.map((r) => (
            <tr key={r.studentId} className="hover:bg-gray-50" data-testid={`score-${r.studentId}`}>
              <td className={`${peopleTd} font-semibold`}>{formatNumber(r.rank, lang)}</td>
              <td className={peopleTd}>
                <Link href={`/admin/students/${r.studentId}`} className="font-medium text-emerald-800 hover:underline">
                  {r.firstName} {r.lastName}
                </Link>
              </td>
              <td className={peopleTd}>{names.get(r.schoolId) ?? "—"}</td>
              <td className={peopleTd}>{formatNumber(r.totals.waterings, lang)}</td>
              <td className={peopleTd}>{formatNumber(r.totals.onTime, lang)}</td>
              <td className={peopleTd}>{t("scoresRegularityValue", { n: formatNumber(r.totals.regularity, lang) })}</td>
              <td className={peopleTd}>{formatNumber(r.totals.photos, lang)}</td>
              <td className={`${peopleTd} font-bold text-emerald-800`}>{formatNumber(r.totals.points, lang)}</td>
            </tr>
          ))}
        </PeopleTable>
      )}
    </div>
  );
}
