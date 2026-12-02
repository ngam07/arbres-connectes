"use client";

/**
 * Carte Leaflet du site public (navigateur uniquement — chargée via MapClient).
 * Collèges = repères verts ; arbres = petits cercles colorés selon leur état.
 */
import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip, useMap, useMapEvents, ZoomControl } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/** Couleurs d'état (identiques à globals.css : --green, --orange, --red, --dead) */
const HEALTH_HEX: Record<string, string> = { green: "#16a34a", orange: "#f59e0b", red: "#dc2626", dead: "#9ca3af" };
import type { PublicMapProps, MapTree, MapSchool } from "./map-types";

const HEALTHS = ["green", "orange", "red", "dead"] as const;

const PIN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M5 20.5v-9l7-4.5 7 4.5v9"/><path d="M10 20.5v-4a2 2 0 0 1 4 0v4"/></svg>`;

/**
 * Repère de collège : anneau coloré = part des arbres dans chaque état.
 * Le HTML ne contient que des nombres calculés ici (aucun texte venant de la base).
 */
function schoolIcon(h: MapSchool["health"]) {
  const total = HEALTHS.reduce((s, k) => s + h[k], 0) || 1;
  let acc = 0;
  const stops = HEALTHS.map((k) => {
    const from = (acc / total) * 360;
    acc += h[k];
    return `var(--${k}) ${from.toFixed(1)}deg ${((acc / total) * 360).toFixed(1)}deg`;
  }).join(",");
  return L.divIcon({
    className: "",
    html: `<span class="school-pin" style="background:conic-gradient(${stops})"><span>${PIN_SVG}</span></span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

/** Repère de collège : un clic zoome sur ses arbres. */
function SchoolMarker({ s, dir, labels }: { s: MapSchool; dir: "ltr" | "rtl"; labels: PublicMapProps["labels"] }) {
  const map = useMap();
  const icon = useMemo(() => schoolIcon(s.health), [s.health]);
  return (
    <Marker position={[s.lat, s.lng]} icon={icon} title={s.name} alt={s.name}
      eventHandlers={{ click: () => { if (map.getZoom() < 17) map.flyTo([s.lat, s.lng], 18, { duration: 0.8 }); } }}>
      <Tooltip permanent direction="top" offset={[0, -24]} className="school-label">
        <span dir={dir}>{s.name}</span>
      </Tooltip>
      <Popup offset={[0, -14]}>
        <div dir={dir} className="space-y-1">
          <p className="text-sm font-semibold">{s.name}</p>
          <p className="text-(--muted)">{s.treeCount}</p>
          <p className="pt-1">
            <a href={s.href} className="font-medium text-(--leaf-deep) underline underline-offset-2">{labels.openSchool}</a>
          </p>
        </div>
      </Popup>
    </Marker>
  );
}

/** De près, les repères de collège rapetissent pour laisser voir les arbres. */
function ZoomClass() {
  const map = useMapEvents({
    zoomend: () => map.getContainer().classList.toggle("map-close", map.getZoom() >= 17),
  });
  return null;
}

/** Cadre la vue sur les collèges affichés (ou sur les arbres d'un seul collège). */
function FitView({ schools, trees, single }: { schools: MapSchool[]; trees: MapTree[]; single: boolean }) {
  const map = useMap();
  useEffect(() => {
    const pts: [number, number][] = single
      ? [...schools.map((s) => [s.lat, s.lng] as [number, number]), ...trees.map((t) => [t.lat, t.lng] as [number, number])]
      : schools.map((s) => [s.lat, s.lng]);
    if (!pts.length) return;
    const bounds = L.latLngBounds(pts);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.flyToBounds(bounds, { padding: [48, 48], maxZoom: single ? 18 : 14, animate: !reduce, duration: 0.8 });
  }, [map, schools, trees, single]);
  return null;
}

export default function PublicMap({ center, schools, trees, labels, lang, withFilter, focusSchoolId, compact, className = "" }: PublicMapProps) {
  const [schoolId, setSchoolId] = useState<number | "all">(focusSchoolId ?? "all");
  const dir = lang === "ar" ? "rtl" : "ltr";

  const shownSchools = useMemo(() => (schoolId === "all" ? schools : schools.filter((s) => s.id === schoolId)), [schools, schoolId]);
  const shownTrees = useMemo(() => (schoolId === "all" ? trees : trees.filter((t) => t.schoolId === schoolId)), [trees, schoolId]);

  return (
    // La carte elle-même reste en LTR (Leaflet) ; les textes posés dessus suivent la langue.
    <div className={`relative isolate overflow-hidden ${className}`} dir="ltr">
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={13}
        scrollWheelZoom={!compact}
        className="h-full w-full"
        attributionControl
        zoomControl={false}
      >
        {/* Zoom en bas à droite : le haut reste libre pour le filtre, le bas-gauche pour la légende */}
        <ZoomControl position="bottomright" />
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
        />
        <ZoomClass />
        <FitView schools={shownSchools} trees={shownTrees} single={schoolId !== "all"} />

        {shownTrees.map((t) => (
          <CircleMarker key={t.id} center={[t.lat, t.lng]} radius={compact ? 3.5 : 5}
            pathOptions={{ className: `tree-dot tree-${t.health}`, color: "#ffffff", weight: 1, fillColor: HEALTH_HEX[t.health], fillOpacity: 0.95 }}>
            <Popup>
              <div dir={dir} className="min-w-40 space-y-1">
                <p className="text-sm font-semibold">{t.code}</p>
                <p className="text-(--muted)">{t.species}</p>
                <p className="flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-full" style={{ background: `var(--${t.health})` }} />
                  {labels.health[t.health]}
                </p>
                <p className="pt-1">
                  <a href={t.href} className="font-medium text-(--leaf-deep) underline underline-offset-2">{labels.openTree}</a>
                </p>
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {shownSchools.map((s) => (
          <SchoolMarker key={s.id} s={s} dir={dir} labels={labels} />
        ))}
      </MapContainer>

      {/* Filtre par collège */}
      {withFilter && (
        <div dir={dir} className="absolute inset-x-3 top-3 z-[1000] sm:inset-x-auto sm:start-3 sm:w-80">
          <label className="flex items-center gap-2 rounded-2xl bg-white/95 px-3 py-2 shadow-[0_4px_20px_rgb(21_48_31/0.12)] backdrop-blur">
            <span className="shrink-0 text-xs text-(--muted)">{labels.filter}</span>
            <select
              value={schoolId}
              onChange={(e) => setSchoolId(e.target.value === "all" ? "all" : Number(e.target.value))}
              className="min-w-0 flex-1 bg-transparent py-1 text-sm font-medium outline-none"
            >
              <option value="all">{labels.allSchools}</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Légende */}
      <div dir={dir} className="absolute bottom-6 start-3 end-14 z-[1000] rounded-2xl sm:end-auto bg-white/95 px-3.5 py-3 text-xs shadow-[0_4px_20px_rgb(21_48_31/0.12)] backdrop-blur">
        {!compact && <p className="mb-1.5 font-semibold">{labels.legend}</p>}
        <ul className={compact ? "flex flex-wrap gap-x-3 gap-y-1" : "space-y-1"}>
          {HEALTHS.map((h) => (
            <li key={h} className="flex items-center gap-2">
              <span className="inline-block size-2.5 rounded-full ring-1 ring-white" style={{ background: `var(--${h})` }} />
              {labels.health[h]}
            </li>
          ))}
          {!compact && (
            <li className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-full bg-(--leaf-deep) ring-2 ring-(--green)" />
              {labels.schoolRing}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
