import Link from "next/link";

/**
 * Briques d'interface de la console « parrains » (composants serveur, sans état).
 * Classes logiques uniquement (RTL).
 */
export const peopleInput =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none";
/** Champ de filtre (largeur naturelle) */
export const peopleInputInline =
  "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none";
export const peopleLabel = "mb-1 block text-sm font-medium text-gray-700";
export const peopleBtn =
  "inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60";
export const peopleBtnGhost =
  "inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60";
export const peopleBtnDanger =
  "inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60";
export const peopleTh = "px-3 py-2 text-start text-xs font-semibold uppercase tracking-wide text-gray-500";
export const peopleTd = "px-3 py-2 align-top text-sm";

export function PeoplePageHeader({
  title,
  intro,
  actions,
}: {
  title: string;
  intro?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {intro && <p className="mt-1 text-sm text-gray-600">{intro}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function PeopleCard({
  title,
  help,
  children,
  className = "",
  id,
}: {
  title?: string;
  help?: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 ${className}`}>
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {help && <p className="mt-1 text-sm text-gray-600">{help}</p>}
      <div className={title || help ? "mt-4" : ""}>{children}</div>
    </section>
  );
}

const TONES = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  orange: "bg-amber-50 text-amber-800 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/20",
  gray: "bg-gray-100 text-gray-700 ring-gray-500/20",
  blue: "bg-sky-50 text-sky-800 ring-sky-600/20",
} as const;

export function PeopleBadge({ tone = "gray", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}

/** Tableau responsive (défilement horizontal sur mobile). */
export function PeopleTable({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl ring-1 ring-black/5">
      <table className="min-w-full divide-y divide-gray-100 bg-white">
        <thead className="bg-gray-50">
          <tr>{head}</tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

export function PeopleEmpty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-white p-6 text-center text-sm text-gray-500 ring-1 ring-black/5">{children}</p>;
}

/** Pagination par liens (?page=N), en conservant les autres paramètres. */
export function PeoplePager({
  page,
  pages,
  basePath,
  params,
  labels,
}: {
  page: number;
  pages: number;
  basePath: string;
  params: Record<string, string | undefined>;
  labels: { prev: string; next: string; pageOf: string };
}) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    q.set("page", String(p));
    return `${basePath}?${q.toString()}`;
  };
  return (
    <nav className="mt-4 flex items-center justify-between gap-2 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className={peopleBtnGhost}>
          {labels.prev}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-gray-600">{labels.pageOf}</span>
      {page < pages ? (
        <Link href={href(page + 1)} className={peopleBtnGhost}>
          {labels.next}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** Numéro de page lu dans les paramètres d'URL (≥ 1). */
export function pageParam(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 && n < 100_000 ? n : 1;
}

export function firstParam(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length < 200 ? s : undefined;
}
