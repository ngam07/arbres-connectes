import { describe, it, expect } from "vitest";
import { addPhoto, addWatering, emptyTotals, rankScores, wateringPunctuality } from "./score";
import { DEFAULT_SETTINGS as S } from "./settings-defaults";

const H = 3_600_000;
// Saison fraîche (janvier) : intervalle de 2 jours ; orange après 12 h de retard, rouge après 48 h.
const tree = { plantedAt: new Date("2027-01-01T08:00:00Z"), intervalDaysHot: 1, intervalDaysCool: 2 };
const prev = new Date("2027-01-10T08:00:00Z");
const due = new Date(prev.getTime() + 48 * H);

describe("ponctualité d'un arrosage", () => {
  it("à temps avant l'échéance et pendant les premières heures de retard", () => {
    expect(wateringPunctuality(tree, prev, new Date(due.getTime() - 3 * H), S)).toBe("on_time");
    expect(wateringPunctuality(tree, prev, new Date(due.getTime() + 11 * H), S)).toBe("on_time");
  });
  it("en retard (orange) puis très en retard (rouge)", () => {
    expect(wateringPunctuality(tree, prev, new Date(due.getTime() + 12 * H), S)).toBe("late");
    expect(wateringPunctuality(tree, prev, new Date(due.getTime() + 48 * H), S)).toBe("very_late");
  });
  it("premier arrosage : compté depuis la plantation", () => {
    expect(wateringPunctuality(tree, null, new Date("2027-01-02T08:00:00Z"), S)).toBe("on_time");
    expect(wateringPunctuality(tree, null, new Date("2027-01-08T08:00:00Z"), S)).toBe("very_late");
  });
});

describe("totaux et classement", () => {
  it("la régularité compte, pas le nombre de litres", () => {
    const t = emptyTotals();
    addWatering(t, "on_time", S);
    addWatering(t, "on_time", S);
    addWatering(t, "late", S);
    addWatering(t, "very_late", S);
    addPhoto(t, S);
    expect(t.waterings).toBe(4);
    expect(t.regularity).toBe(50);
    expect(t.points).toBe(2 * S.scoreOnTime + S.scoreLate + S.scoreVeryLate + S.scoreMonthlyPhoto);
  });
  it("rangs : points, puis régularité ; ex æquo au même rang", () => {
    const mk = (id: number, points: number, regularity: number) => ({
      id,
      totals: { ...emptyTotals(), points, regularity, waterings: 5 },
    });
    const r = rankScores([mk(1, 50, 80), mk(2, 70, 60), mk(3, 50, 90), mk(4, 50, 80)]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([[2, 1], [3, 2], [1, 3], [4, 3]]);
  });
});
