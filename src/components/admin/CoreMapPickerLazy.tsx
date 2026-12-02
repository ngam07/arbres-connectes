"use client";

import dynamic from "next/dynamic";
import type { MapPickerProps } from "./CoreMapPicker";

/** Enveloppe client : la carte n'est jamais rendue côté serveur. */
export function CoreMapPickerLazy(props: MapPickerProps & { loadingLabel: string }) {
  const { loadingLabel, ...rest } = props;
  return <Inner {...rest} fallback={loadingLabel} />;
}

const Map = dynamic(() => import("./CoreMapPicker"), {
  ssr: false,
  loading: () => <div className="h-72 w-full animate-pulse rounded-xl bg-emerald-50" />,
});

function Inner({ fallback, ...p }: MapPickerProps & { fallback: string }) {
  return (
    <div aria-label={fallback}>
      <Map {...p} />
    </div>
  );
}
