"use client";

import dynamic from "next/dynamic";
import type { PublicMapProps } from "./map-types";

/** Leaflet lit `window` dès l'import : la carte n'est rendue que dans le navigateur. */
const PublicMap = dynamic(() => import("./PublicMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-(--leaf-soft)" />,
});

export function MapClient({ className = "", ...rest }: PublicMapProps) {
  return (
    <div className={`relative ${className}`}>
      <PublicMap {...rest} className="h-full w-full" />
    </div>
  );
}
