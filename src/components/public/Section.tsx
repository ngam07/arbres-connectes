import Link from "next/link";
import { IconArrow } from "./Icons";

/** Conteneur de page et titres de section du site public. */
export function Container({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-6xl px-5 sm:px-8 ${className}`}>{children}</div>;
}

export function Section({ title, lead, action, children, id }: {
  title: string;
  lead?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="mt-16 sm:mt-20">
      <Container>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="max-w-2xl">
            <h2 id={id ? `${id}-title` : undefined} className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h2>
            {lead && <p className="mt-2 text-[15px] leading-relaxed text-(--muted)">{lead}</p>}
          </div>
          {action}
        </div>
        {children}
      </Container>
    </section>
  );
}

/** Lien d'action secondaire (texte + flèche orientée selon la langue ; `back` = retour). */
export function TextLink({ href, children, back }: { href: string; children: React.ReactNode; back?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-full px-1 text-sm font-medium text-(--leaf-deep) hover:underline">
      {back && <IconArrow back />}
      {children}
      {!back && <IconArrow />}
    </Link>
  );
}
