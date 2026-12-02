import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, gt, isNull, ne, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccessSchool, requireStaff } from "@/lib/auth/dal";
import { getT } from "@/lib/i18n/server";
import { formatDate, pick, translator } from "@/lib/i18n/core";
import { adminPeople } from "@/lib/i18n/dict/admin-people";
import { common } from "@/lib/i18n/dict/common";
import { getSettings } from "@/lib/settings";
import { getTreeStates } from "@/lib/trees";
import { treeCode } from "@/lib/utils";
import { visibleSchools } from "@/lib/people/server";
import { PeopleActionForm } from "@/components/admin/PeopleActionForm";
import { PeopleStudentFields } from "@/components/admin/PeopleStudentFields";
import {
  PeopleBadge, PeopleCard, PeoplePageHeader, peopleBtnDanger, peopleBtnGhost, peopleInput, peopleLabel,
} from "@/components/admin/PeopleUi";
import {
  addSponsorshipsAction, addTemporarySponsorshipAction, removeSponsorshipAction, resetStudentCodeAction,
  setStudentActiveAction, updateStudentAction,
} from "../actions";

const HEALTH_TONE = { green: "green", orange: "orange", red: "red", dead: "gray" } as const;

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireStaff("team");
  const { t, lang } = await getT(adminPeople);
  const c = translator(common, lang);
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound();

  const [st] = await db.select().from(schema.students).where(eq(schema.students.id, id)).limit(1);
  if (!st || !canAccessSchool(u, st.schoolId)) notFound();

  const settings = await getSettings();
  const tz = settings.timezone;
  const now = new Date();
  const [schools, sponsorships, schoolTrees, others] = await Promise.all([
    visibleSchools(u),
    db
      .select({
        id: schema.sponsorships.id,
        treeId: schema.sponsorships.treeId,
        temporary: schema.sponsorships.temporary,
        startsAt: schema.sponsorships.startsAt,
        endsAt: schema.sponsorships.endsAt,
      })
      .from(schema.sponsorships)
      .where(
        and(
          eq(schema.sponsorships.studentId, st.id),
          or(isNull(schema.sponsorships.endsAt), gt(schema.sponsorships.endsAt, now)),
        ),
      )
      .orderBy(asc(schema.sponsorships.treeId), asc(schema.sponsorships.startsAt)),
    getTreeStates(and(eq(schema.trees.schoolId, st.schoolId), eq(schema.trees.status, "alive")), settings),
    db
      .select({ id: schema.students.id, firstName: schema.students.firstName, lastName: schema.students.lastName })
      .from(schema.students)
      .where(and(eq(schema.students.schoolId, st.schoolId), eq(schema.students.active, true), ne(schema.students.id, st.id)))
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName)),
  ]);

  const stateById = new Map(schoolTrees.map((s) => [s.id, s]));
  const permanentIds = new Set(sponsorships.filter((s) => !s.temporary).map((s) => s.treeId));
  const available = schoolTrees.filter((s) => !permanentIds.has(s.id));
  const ownTrees = [...new Set(sponsorships.filter((s) => s.startsAt <= now).map((s) => s.treeId))].filter((tid) =>
    stateById.has(tid),
  );
  const healthLabel = { green: c("healthGreen"), orange: c("healthOrange"), red: c("healthRed"), dead: c("healthDead") };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  // La fin incluse est le jour précédant endsAt (minuit local)
  const lastDay = (d: Date) => new Date(d.getTime() - 1);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PeoplePageHeader title={`${st.firstName} ${st.lastName}`}
        intro={pick(lang, schools.find((s) => s.id === st.schoolId)?.nameFr ?? "", schools.find((s) => s.id === st.schoolId)?.nameAr ?? "")}
        actions={<>
          {st.active ? <PeopleBadge tone="green">{t("active")}</PeopleBadge> : <PeopleBadge>{t("inactive")}</PeopleBadge>}
          <Link href="/admin/students" className={peopleBtnGhost}>{t("backToList")}</Link>
        </>} />

      <div className="grid gap-6 lg:grid-cols-3">
        <PeopleCard title={t("infoTitle")} className="lg:col-span-2">
          <PeopleActionForm action={updateStudentAction} lang={lang} submitLabel={c("save")} testId="student-edit-form">
            <input type="hidden" name="id" value={st.id} />
            <PeopleStudentFields lang={lang} schools={schools} values={st} />
          </PeopleActionForm>
        </PeopleCard>

        <PeopleCard title={t("accountTitle")}>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-gray-500">{t("lastSeen")}</dt>
              <dd>{st.lastSeenAt ? formatDate(st.lastSeenAt, lang, true, tz) : t("never")}</dd>
            </div>
            {st.failedAttempts >= 20 ? (
              <p className="font-medium text-red-700">{t("lockedHard")}</p>
            ) : st.lockedUntil && st.lockedUntil > now && (
              <p className="text-red-700">{t("lockedUntil", { date: formatDate(st.lockedUntil, lang, true, tz) })}</p>
            )}
            {st.whatsappFailedAt && (
              <p className="text-red-700">
                {t("waFailedSince", { date: formatDate(st.whatsappFailedAt, lang, true, tz), n: st.whatsappFailCount })}
              </p>
            )}
          </dl>
          <p className="mt-4 text-sm text-gray-600">{t("resetCodeHelp")}</p>
          <PeopleActionForm action={resetStudentCodeAction} lang={lang} submitLabel={t("resetCode")}
            confirmText={t("resetCodeConfirm")} className="mt-2" testId="student-reset-form">
            <input type="hidden" name="id" value={st.id} />
          </PeopleActionForm>
          <p className="mt-6 text-sm text-gray-600">{t("deactivateHelp")}</p>
          <PeopleActionForm action={setStudentActiveAction} lang={lang}
            submitLabel={st.active ? t("deactivate") : t("reactivate")}
            submitClassName={st.active ? peopleBtnDanger : peopleBtnGhost} className="mt-2" testId="student-active-form">
            <input type="hidden" name="id" value={st.id} />
            <input type="hidden" name="active" value={st.active ? "0" : "1"} />
          </PeopleActionForm>
        </PeopleCard>
      </div>

      <PeopleCard title={t("sponsorshipsTitle")} id="sponsorships">
        {sponsorships.length === 0 ? (
          <p className="text-sm text-gray-500">{t("noSponsorship")}</p>
        ) : (
          <ul className="divide-y divide-gray-100" data-testid="sponsorship-list">
            {sponsorships.map((s) => {
              const state = stateById.get(s.treeId);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Link href={`/admin/trees/${s.treeId}`} className="font-mono font-medium text-emerald-800 hover:underline" dir="ltr">
                      {treeCode(s.treeId)}
                    </Link>
                    {state && <span className="text-gray-600">{pick(lang, state.speciesFr, state.speciesAr)}</span>}
                    {state && <PeopleBadge tone={HEALTH_TONE[state.health]}>{healthLabel[state.health]}</PeopleBadge>}
                    {s.temporary && s.endsAt ? (
                      <PeopleBadge tone="blue">
                        {t("temporaryFromTo", { from: formatDate(s.startsAt, lang, false, tz), to: formatDate(lastDay(s.endsAt), lang, false, tz) })}
                      </PeopleBadge>
                    ) : (
                      <PeopleBadge>{t("permanent")}</PeopleBadge>
                    )}
                  </div>
                  <PeopleActionForm action={removeSponsorshipAction} lang={lang} submitLabel={t("removeSponsorship")}
                    submitClassName={peopleBtnDanger} confirmText={t("removeConfirm")}>
                    <input type="hidden" name="sponsorshipId" value={s.id} />
                  </PeopleActionForm>
                </li>
              );
            })}
          </ul>
        )}
      </PeopleCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <PeopleCard title={t("addTrees")} help={t("addTreesHelp")}>
          {!st.active ? (
            <p className="text-sm text-gray-500">{t("errStudentInactive")}</p>
          ) : available.length === 0 ? (
            <p className="text-sm text-gray-500">{t("noTreeAvailable")}</p>
          ) : (
            <PeopleActionForm action={addSponsorshipsAction} lang={lang} submitLabel={t("attach")} resetOnSuccess testId="attach-form">
              <input type="hidden" name="id" value={st.id} />
              <div className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
                {available.map((tr) => (
                  <label key={tr.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-gray-50">
                    <input type="checkbox" name="treeIds" value={tr.id} className="size-4 accent-emerald-600" />
                    <span className="whitespace-nowrap font-mono" dir="ltr">{tr.code}</span>
                    <span className="text-gray-600">{pick(lang, tr.speciesFr, tr.speciesAr)}</span>
                    <span className="ms-auto whitespace-nowrap text-xs text-gray-500">{t("sponsorsN", { n: tr.sponsorCount })}</span>
                  </label>
                ))}
              </div>
            </PeopleActionForm>
          )}
        </PeopleCard>

        <PeopleCard title={t("tempTitle")} help={t("tempHelp")}>
          {ownTrees.length === 0 ? (
            <p className="text-sm text-gray-500">{t("needTreesForTemp")}</p>
          ) : others.length === 0 ? (
            <p className="text-sm text-gray-500">{t("noOtherStudent")}</p>
          ) : (
            <PeopleActionForm action={addTemporarySponsorshipAction} lang={lang} submitLabel={t("tempSubmit")} testId="temp-form">
              <input type="hidden" name="id" value={st.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className={peopleLabel}>{t("tempTree")}</span>
                  <select name="treeId" required className={peopleInput}>
                    {ownTrees.map((tid) => (
                      <option key={tid} value={tid}>{treeCode(tid)}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={peopleLabel}>{t("tempSubstitute")}</span>
                  <select name="substituteId" required className={peopleInput}>
                    {others.map((o) => (
                      <option key={o.id} value={o.id}>{o.firstName} {o.lastName}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={peopleLabel}>{t("startDate")}</span>
                  <input type="date" name="from" required min={today} defaultValue={today} className={peopleInput} dir="ltr" />
                </label>
                <label className="block">
                  <span className={peopleLabel}>{t("endDate")}</span>
                  <input type="date" name="to" required min={today} className={peopleInput} dir="ltr" />
                </label>
              </div>
            </PeopleActionForm>
          )}
        </PeopleCard>
      </div>
    </div>
  );
}
