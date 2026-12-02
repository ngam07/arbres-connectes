/**
 * Pictogrammes fins dessinés à la main (trait 1,5 px, couleur = currentColor).
 * Ce ne sont pas des logos : de simples symboles pour les indicateurs.
 */
type P = { className?: string };

function Svg({ className = "size-6", children }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

/** Jeune arbre planté */
export const IconSapling = (p: P) => (
  <Svg {...p}>
    <path d="M12 21v-9" />
    <path d="M12 12c0-3.5 2.4-6 6-6 0 3.5-2.4 6-6 6Z" />
    <path d="M12 15c0-2.8-2-5-5-5 0 2.8 2 5 5 5Z" />
    <path d="M7 21h10" />
  </Svg>
);

/** Arbre au feuillage plein (vivant) */
export const IconTree = (p: P) => (
  <Svg {...p}>
    <path d="M12 21v-6" />
    <path d="M12 15c-3.9 0-7-2.6-7-6a5.5 5.5 0 0 1 7-5.3A5.5 5.5 0 0 1 19 9c0 3.4-3.1 6-7 6Z" />
    <path d="m12 15-2.5-2.5M12 13l2-2" />
  </Svg>
);

/** Cœur-feuille (survie) */
export const IconHeartLeaf = (p: P) => (
  <Svg {...p}>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
    <path d="M12 16V9" />
  </Svg>
);

/** Nuage et molécule (CO₂) */
export const IconCo2 = (p: P) => (
  <Svg {...p}>
    <path d="M7 17h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.4A3.3 3.3 0 0 0 7 17Z" />
    <path d="M10.5 13.6a1.4 1.4 0 1 0 0-2.2M14 13.8a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z" />
  </Svg>
);

/** Goutte (arrosage) */
export const IconDrop = (p: P) => (
  <Svg {...p}>
    <path d="M12 3.5s6 6.5 6 10.5a6 6 0 0 1-12 0c0-4 6-10.5 6-10.5Z" />
    <path d="M9 14.5a3 3 0 0 0 3 3" />
  </Svg>
);

/** Arrosoir (litres) */
export const IconCan = (p: P) => (
  <Svg {...p}>
    <path d="M6 10h9v8a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 6 18v-8Z" />
    <path d="M15 12.5 20 8" />
    <path d="M19 6.5l2 2.5" />
    <path d="M8 10V8a2.5 2.5 0 0 1 5 0v2" />
  </Svg>
);

/** Règle verticale (croissance) */
export const IconGrowth = (p: P) => (
  <Svg {...p}>
    <path d="M6 3.5v17" />
    <path d="M6 6h3M6 10h2M6 14h3M6 18h2" />
    <path d="m14 9 3-3.5L20 9" />
    <path d="M17 5.5V20" />
  </Svg>
);

/** Bâtiment scolaire */
export const IconSchool = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 20.5h17" />
    <path d="M5 20.5v-9l7-4.5 7 4.5v9" />
    <path d="M10 20.5v-4a2 2 0 0 1 4 0v4" />
    <path d="M12 7V3.5h3" />
  </Svg>
);

/** Horloge (à temps) */
export const IconClock = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

/** Calendrier */
export const IconCalendar = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
    <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
  </Svg>
);

/** Repère de carte */
export const IconPin = (p: P) => (
  <Svg {...p}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
    <circle cx="12" cy="10" r="2.3" />
  </Svg>
);

/** Flèche « suivant » (ou « retour » avec back) — retournée automatiquement en arabe */
export const IconArrow = ({ className = "size-4", back = false }: P & { back?: boolean }) => (
  <Svg className={`${className} ${back ? "-scale-x-100 rtl:scale-x-100" : "rtl:-scale-x-100"}`}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);

/** Personnes (parrains) */
export const IconPeople = (p: P) => (
  <Svg {...p}>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" />
    <path d="M15.5 6a3 3 0 0 1 0 5.6M17.5 14.6a5.5 5.5 0 0 1 3 4.9" />
  </Svg>
);
