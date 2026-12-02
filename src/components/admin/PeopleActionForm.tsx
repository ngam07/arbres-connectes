"use client";

import { useActionState, useRef, useState, startTransition, useEffect } from "react";
import Link from "next/link";
import { translator, type Lang } from "@/lib/i18n/core";
import { adminPeople, type PeopleKey } from "@/lib/i18n/dict/admin-people";
import type { ActionResult, PeopleAction } from "@/lib/people/types";

/**
 * Formulaire générique branché sur une action serveur.
 * - pas de remise à zéro automatique en cas d'erreur (la saisie est conservée) ;
 * - affiche le message de succès / d'erreur traduit ;
 * - affiche UNE FOIS le code de connexion renvoyé par l'action (création, réinitialisation).
 */
export function PeopleActionForm({
  action,
  lang,
  children,
  submitLabel,
  submitClassName,
  confirmText,
  resetOnSuccess = false,
  className = "",
  successHref,
  successHrefLabel,
  testId,
}: {
  action: PeopleAction;
  lang: Lang;
  children?: React.ReactNode;
  submitLabel: string;
  submitClassName?: string;
  confirmText?: string;
  resetOnSuccess?: boolean;
  className?: string;
  /** Lien affiché après succès ; « {id} » est remplacé par l'id renvoyé */
  successHref?: string;
  successHrefLabel?: string;
  testId?: string;
}) {
  const t = translator(adminPeople, lang);
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(action, null);
  const [codeVisible, setCodeVisible] = useState(false);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmText && !window.confirm(confirmText)) return;
    const fd = new FormData(e.currentTarget);
    setCodeVisible(true);
    startTransition(() => formAction(fd));
  }

  return (
    <div className={className}>
      <form ref={ref} onSubmit={onSubmit} className="space-y-4" data-testid={testId}>
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending}
            className={submitClassName ?? "inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"}>
            {submitLabel}
          </button>
          {state && !state.ok && (
            <p className="text-sm text-red-600" role="alert">
              {t(state.error, state.vars)}
            </p>
          )}
          {state?.ok && state.msg && !state.code && (
            <p className="text-sm text-emerald-700" role="status">
              {t(state.msg, state.vars)}
            </p>
          )}
        </div>
        {state && !state.ok && state.fields && Object.keys(state.fields).length > 0 && (
          <ul className="list-disc ps-5 text-sm text-red-600">
            {Object.entries(state.fields).map(([field, f]) => (
              <li key={field}>
                {field in adminPeople.fr && <strong className="font-medium">{t(field as PeopleKey)} : </strong>}
                {t(f.key, f.vars)}
              </li>
            ))}
          </ul>
        )}
      </form>

      {state?.ok && state.code && codeVisible && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4" data-testid="people-code-panel">
          {state.msg && <p className="text-sm font-medium text-emerald-800">{t(state.msg, state.vars)}</p>}
          <p className="mt-1 text-sm font-semibold text-amber-900">{t("codeTitle")}</p>
          <p dir="ltr" className="my-2 text-center font-mono text-4xl font-bold tracking-[0.3em] text-gray-900" data-testid="people-code">
            {state.code}
          </p>
          <p className="text-sm text-amber-900">{t("codeOnce")}</p>
          <p className={`mt-2 text-sm ${state.waOk ? "text-emerald-700" : "text-red-700"}`} data-testid="people-wa-status">
            {state.waOk ? t("codeWaSent") : t("codeWaFailed", { error: state.waError ?? "?" })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCodeVisible(false)}
              className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100">
              {t("codeHide")}
            </button>
            {successHref && state.id && (
              <Link href={successHref.replace("{id}", String(state.id))}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
                {successHrefLabel}
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
