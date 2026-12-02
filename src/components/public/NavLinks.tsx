"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Liens de navigation du site public, avec l'onglet courant mis en évidence. */
export function NavLinks({ items, label }: { items: { href: string; label: string; also?: string[] }[]; label: string }) {
  const path = usePathname();
  const under = (href: string) => path === href || path.startsWith(href + "/");
  const isActive = (it: { href: string; also?: string[] }) =>
    it.href === "/" ? path === "/" : under(it.href) || (it.also ?? []).some(under);
  return (
    <nav aria-label={label} className="flex items-center gap-1">
      {items.map((it) => {
        const active = isActive(it);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
              active ? "bg-(--leaf-soft) text-(--leaf-deep)" : "text-(--muted) hover:text-(--ink)"
            }`}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
