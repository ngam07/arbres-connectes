import { describe, it, expect } from "vitest";
import {
  canWater,
  health,
  nextDueAt,
  isHotSeason,
  acceptedWateringTime,
  localMonthKey,
  type TreeWateringInput,
} from "./watering";
import { DEFAULT_SETTINGS as S } from "./settings-defaults";

const H = 3_600_000;
const jan = new Date("2027-01-10T08:00:00Z"); // saison fraîche
const jun = new Date("2027-06-10T08:00:00Z"); // saison chaude

function tree(over: Partial<TreeWateringInput> = {}): TreeWateringInput {
  return {
    status: "alive",
    plantedAt: new Date("2027-01-01T08:00:00Z"),
    intervalDaysHot: 1,
    intervalDaysCool: 2,
    lastWateredAt: null,
    ...over,
  };
}

describe("saisons", () => {
  it("juin est chaud, janvier est frais", () => {
    expect(isHotSeason(jun, S)).toBe(true);
    expect(isHotSeason(jan, S)).toBe(false);
  });
});

describe("échéance", () => {
  it("utilise l'intervalle de la saison du dernier arrosage", () => {
    const t = tree({ lastWateredAt: jan });
    expect(nextDueAt(t, S).getTime()).toBe(jan.getTime() + 48 * H);
    const t2 = tree({ lastWateredAt: jun });
    expect(nextDueAt(t2, S).getTime()).toBe(jun.getTime() + 24 * H);
  });
  it("part de la plantation si jamais arrosé", () => {
    const t = tree();
    expect(nextDueAt(t, S).getTime()).toBe(t.plantedAt.getTime() + 48 * H);
  });
});

describe("anti-surarrosage", () => {
  it("bloque un second arrosage juste après le premier", () => {
    const t = tree({ lastWateredAt: jan });
    const r = canWater(t, new Date(jan.getTime() + 2 * H), S);
    expect(r.ok).toBe(false);
    if (!r.ok && r.reason === "too_soon") {
      expect(r.nextAllowedAt.getTime()).toBe(jan.getTime() + (48 - S.earlyWindowHours) * H);
    }
  });
  it("autorise dans la fenêtre anticipée", () => {
    const t = tree({ lastWateredAt: jan });
    expect(canWater(t, new Date(jan.getTime() + 43 * H), S).ok).toBe(true);
  });
  it("autorise un arbre jamais arrosé", () => {
    expect(canWater(tree(), jan, S).ok).toBe(true);
  });
  it("refuse un arbre mort", () => {
    expect(canWater(tree({ status: "dead" }), jan, S)).toEqual({ ok: false, reason: "dead" });
  });
});

describe("couleur d'état", () => {
  const t = tree({ lastWateredAt: jan }); // échéance jan + 48 h
  it("vert avant le seuil de retard", () => {
    expect(health(t, new Date(jan.getTime() + 50 * H), S)).toBe("green");
  });
  it("orange après lateAfterHours", () => {
    expect(health(t, new Date(jan.getTime() + (48 + S.lateAfterHours) * H), S)).toBe("orange");
  });
  it("rouge après criticalAfterHours", () => {
    expect(health(t, new Date(jan.getTime() + (48 + S.criticalAfterHours) * H), S)).toBe("red");
  });
  it("mort reste mort", () => {
    expect(health(tree({ status: "replaced" }), jan, S)).toBe("dead");
  });
});

describe("heure hors-ligne", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  it("retient l'heure du serveur sans heure client", () => {
    expect(acceptedWateringTime(null, now, S)).toEqual({ at: now, offline: false });
  });
  it("accepte une heure passée récente", () => {
    const c = new Date(now.getTime() - 5 * H);
    expect(acceptedWateringTime(c, now, S)).toEqual({ at: c, offline: true });
  });
  it("refuse une heure dans le futur (triche)", () => {
    const c = new Date(now.getTime() + 5 * H);
    expect(acceptedWateringTime(c, now, S).at).toEqual(now);
  });
  it("refuse une heure trop ancienne", () => {
    const c = new Date(now.getTime() - 100 * H);
    expect(acceptedWateringTime(c, now, S).at).toEqual(now);
  });
});

describe("mois local", () => {
  it("format AAAA-MM", () => {
    expect(localMonthKey(jan, S.timezone)).toBe("2027-01");
  });
});
