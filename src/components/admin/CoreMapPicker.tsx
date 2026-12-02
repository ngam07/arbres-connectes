"use client";

/**
 * Carte Leaflet (fond OpenStreetMap) pour choisir une position par clic.
 * Chargée uniquement dans le navigateur via CoreMapPickerLazy (Leaflet lit `window`).
 */
import "leaflet/dist/leaflet.css";
import { useEffect } from "react";
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";

export type MapPickerProps = {
  center: { lat: number; lng: number };
  value: { lat: number; lng: number } | null;
  onPick: (p: { lat: number; lng: number }) => void;
  /** Change quand la ville change : recentre la carte */
  recenterKey?: string | number;
};

function ClickHandler({ onPick }: { onPick: MapPickerProps["onPick"] }) {
  useMapEvents({
    click(e) {
      onPick({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
    },
  });
  return null;
}

function Recenter({ lat, lng, k }: { lat: number; lng: number; k?: string | number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], map.getZoom());
    // Recentrer seulement quand la clé (ville / position saisie) change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k]);
  return null;
}

export default function CoreMapPicker({ center, value, onPick, recenterKey }: MapPickerProps) {
  const start = value ?? center;
  return (
    <MapContainer
      center={[start.lat, start.lng]}
      zoom={value ? 15 : 12}
      scrollWheelZoom
      className="h-72 w-full rounded-xl ring-1 ring-black/10"
      style={{ zIndex: 0 }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <ClickHandler onPick={onPick} />
      <Recenter lat={start.lat} lng={start.lng} k={recenterKey} />
      {value && (
        <CircleMarker
          center={[value.lat, value.lng]}
          radius={9}
          pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#16a34a", fillOpacity: 1 }}
        />
      )}
    </MapContainer>
  );
}
