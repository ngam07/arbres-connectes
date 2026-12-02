/**
 * Contrôles de cohérence des coordonnées GPS d'un collège — fonctions pures, testées.
 */

/** Distance maximale (km) entre un collège et le centre de sa ville. */
export const MAX_SCHOOL_DISTANCE_KM = 60;

/** Distance à vol d'oiseau entre deux points (formule de haversine), en kilomètres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type PositionCheck =
  | { ok: true }
  | { ok: false; error: "lat_range" | "lng_range" }
  | { ok: false; error: "too_far"; km: number };

/** Vérifie qu'une position est valide ET proche du centre de la ville choisie. */
export function checkSchoolPosition(
  pos: { lat: number; lng: number },
  cityCenter: { lat: number; lng: number },
  maxKm = MAX_SCHOOL_DISTANCE_KM,
): PositionCheck {
  if (!Number.isFinite(pos.lat) || pos.lat < -90 || pos.lat > 90) return { ok: false, error: "lat_range" };
  if (!Number.isFinite(pos.lng) || pos.lng < -180 || pos.lng > 180) return { ok: false, error: "lng_range" };
  const km = distanceKm(pos, cityCenter);
  if (km > maxKm) return { ok: false, error: "too_far", km: Math.round(km) };
  return { ok: true };
}
