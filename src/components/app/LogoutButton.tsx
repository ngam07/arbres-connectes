"use client";

import { studentLogoutAction } from "@/app/app/login/actions";
import { setCurrentStudent } from "./offline-queue";

/** Déconnexion : efface aussi les pages personnelles gardées hors-ligne. */
export function LogoutButton({ label }: { label: string }) {
  return (
    <form
      action={studentLogoutAction}
      onSubmit={() => {
        navigator.serviceWorker?.controller?.postMessage({ type: "clear" });
        void setCurrentStudent(null).catch(() => {});
      }}
    >
      <button className="whitespace-nowrap rounded-full px-2 py-2 text-sm font-medium text-gray-600 active:bg-gray-100">{label}</button>
    </form>
  );
}
