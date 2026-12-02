"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "./actions";

type Labels = {
  email: string;
  password: string;
  submit: string;
  invalid: string;
  locked: string;
  rate_limited: string;
};

export function LoginForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, null);
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{labels.email}</span>
        <input name="email" type="email" required autoComplete="username" dir="ltr"
          className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-emerald-600 focus:outline-none" />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{labels.password}</span>
        <input name="password" type="password" required autoComplete="current-password" dir="ltr"
          className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-emerald-600 focus:outline-none" />
      </label>
      {state?.error && <p className="text-sm text-red-600" role="alert">{labels[state.error]}</p>}
      <button disabled={pending}
        className="w-full rounded-lg bg-emerald-600 py-2.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
        {labels.submit}
      </button>
    </form>
  );
}
