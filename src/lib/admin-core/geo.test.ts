import { describe, expect, it } from "vitest";
import { checkSchoolPosition, distanceKm } from "./geo";

const NKTT = { lat: 18.0735, lng: -15.9582 };

describe("distanceKm", () => {
  it("vaut 0 pour un même point", () => {
    expect(distanceKm(NKTT, NKTT)).toBe(0);
  });
  it("Nouakchott → Dakar ≈ 400 km", () => {
    const d = distanceKm(NKTT, { lat: 14.7167, lng: -17.4677 });
    expect(d).toBeGreaterThan(380);
    expect(d).toBeLessThan(420);
  });
});

describe("checkSchoolPosition", () => {
  it("accepte un collège en ville", () => {
    expect(checkSchoolPosition({ lat: 18.09, lng: -15.97 }, NKTT)).toEqual({ ok: true });
  });
  it("refuse une latitude hors bornes", () => {
    expect(checkSchoolPosition({ lat: 91, lng: 0 }, NKTT)).toEqual({ ok: false, error: "lat_range" });
  });
  it("refuse une longitude hors bornes", () => {
    expect(checkSchoolPosition({ lat: 18, lng: -181 }, NKTT)).toEqual({ ok: false, error: "lng_range" });
  });
  it("refuse une inversion lat/lng (loin de la ville)", () => {
    const r = checkSchoolPosition({ lat: -15.97, lng: 18.09 }, NKTT);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("too_far");
  });
  it("refuse au-delà de 60 km", () => {
    const r = checkSchoolPosition({ lat: 18.7, lng: -15.95 }, NKTT);
    expect(r).toMatchObject({ ok: false, error: "too_far" });
  });
});
