import { describe, expect, it } from "vitest";
import { buildCodeMessage, localDayStart, temporaryPeriod, splitList, isValidTimeZone } from "./pure";
import { parseSettingsForm, changedKeys } from "./settings-form";
import { DEFAULT_SETTINGS } from "@/lib/domain/settings-defaults";

/** Petit FormData de test à partir d'un objet. */
function form(values: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) {
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  }
  return f;
}

function defaultsForm(over: Record<string, string | string[]> = {}) {
  const base: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (k === "hotSeasonMonths") base[k] = (v as number[]).map(String);
    else if (Array.isArray(v)) base[k] = v.join("\n");
    else base[k] = String(v);
  }
  return form({ ...base, ...over });
}

describe("buildCodeMessage", () => {
  it("contient le code, l'adresse de connexion, le français et l'arabe", () => {
    const m = buildCodeMessage("fr", "Aminata", "042137", "https://arbres.example/");
    expect(m).toContain("042137");
    expect(m).toContain("https://arbres.example/app/login");
    expect(m).toContain("bonjour Aminata");
    expect(m).toContain("مرحباً Aminata");
    expect(m.indexOf("bonjour")).toBeLessThan(m.indexOf("مرحباً"));
  });
  it("met l'arabe en premier pour un collégien arabophone", () => {
    const m = buildCodeMessage("ar", "Sidi", "000001", "http://x");
    expect(m.indexOf("مرحباً")).toBeLessThan(m.indexOf("bonjour"));
  });
});

describe("dates des parrainages temporaires", () => {
  it("minuit local à Nouakchott (UTC+0) et à Paris (UTC+1 en hiver)", () => {
    expect(localDayStart("2026-12-20", "Africa/Nouakchott")?.toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(localDayStart("2026-12-20", "Europe/Paris")?.toISOString()).toBe("2026-12-19T23:00:00.000Z");
    expect(localDayStart("2026-02-30", "Africa/Nouakchott")).toBeNull();
    expect(localDayStart("20/12/2026", "Africa/Nouakchott")).toBeNull();
  });
  it("période : fin incluse, refus si passée, inversée ou trop longue", () => {
    const now = new Date("2026-12-02T10:00:00Z");
    const p = temporaryPeriod("2026-12-20", "2027-01-04", "Africa/Nouakchott", now);
    expect(p?.startsAt.toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(p?.endsAt.toISOString()).toBe("2027-01-05T00:00:00.000Z");
    expect(temporaryPeriod("2026-12-02", "2026-12-02", "Africa/Nouakchott", now)).not.toBeNull();
    expect(temporaryPeriod("2026-11-01", "2026-11-10", "Africa/Nouakchott", now)).toBeNull();
    expect(temporaryPeriod("2026-12-10", "2026-12-05", "Africa/Nouakchott", now)).toBeNull();
    expect(temporaryPeriod("2026-12-10", "2027-06-10", "Africa/Nouakchott", now)).toBeNull();
  });
});

describe("outils", () => {
  it("splitList", () => {
    expect(splitList(" a \n\nb, a ; c ")).toEqual(["a", "b", "c"]);
  });
  it("isValidTimeZone", () => {
    expect(isValidTimeZone("Africa/Nouakchott")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("parseSettingsForm", () => {
  it("accepte les valeurs par défaut telles quelles", () => {
    const r = parseSettingsForm(defaultsForm());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual(DEFAULT_SETTINGS);
  });
  it("normalise numéros et e-mails, trie les mois", () => {
    const r = parseSettingsForm(
      defaultsForm({ hotSeasonMonths: ["9", "4", "4"], adminWhatsapps: "+222 44 00 00 00\n44000000", weeklySummaryEmails: "A@B.org" }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.hotSeasonMonths).toEqual([4, 9]);
      expect(r.value.adminWhatsapps).toEqual(["22244000000"]);
      expect(r.value.weeklySummaryEmails).toEqual(["a@b.org"]);
    }
  });
  it("refuse rouge avant orange", () => {
    const r = parseSettingsForm(defaultsForm({ lateAfterHours: "48", criticalAfterHours: "24" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields.criticalAfterHours?.key).toBe("errCriticalAfterLate");
  });
  it("refuse des jours photo non croissants ou hors 1..28", () => {
    const r1 = parseSettingsForm(defaultsForm({ photoReminderDay: "7", photoRelaunchDay: "7" }));
    expect(r1.ok).toBe(false);
    const r2 = parseSettingsForm(defaultsForm({ photoAdminDay: "31" }));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.fields.photoAdminDay?.key).toBe("errRange");
  });
  it("refuse les valeurs non entières, vides, hors bornes, fuseau et listes invalides", () => {
    expect(parseSettingsForm(defaultsForm({ earlyWindowHours: "2.5" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ maxMessagesPerDay: "" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ quietHoursStart: "24" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ timezone: "Nowhere/City" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ adminWhatsapps: "12" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ weeklySummaryEmails: "pas-un-mail" })).ok).toBe(false);
    expect(parseSettingsForm(defaultsForm({ hotSeasonMonths: ["13"] })).ok).toBe(false);
  });
  it("changedKeys", () => {
    expect(changedKeys(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, lateAfterHours: 10 })).toEqual(["lateAfterHours"]);
  });
});
