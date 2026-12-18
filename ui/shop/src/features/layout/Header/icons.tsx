/**
 * Pictogrammes de l'en-tête, en SVG inline.
 *
 * Pas de bibliothèque d'icônes : trois traits de contour suffisent, et un
 * paquet de plus à charger pour trois pictogrammes serait disproportionné.
 * `aria-hidden` partout : le libellé textuel est toujours à côté, ou porté par
 * un `aria-label` sur le bouton.
 */
const commun = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function IconePanier(): React.JSX.Element {
  return (
    <svg {...commun}>
      <path d="M6 7h13l-1.2 8.4a2 2 0 0 1-2 1.6H9.2a2 2 0 0 1-2-1.6L5.6 4.8A1 1 0 0 0 4.6 4H3" />
      <circle cx="9.5" cy="20" r="1.2" />
      <circle cx="16.5" cy="20" r="1.2" />
    </svg>
  );
}

export function IconeCompte(): React.JSX.Element {
  return (
    <svg {...commun}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

export function IconeChevron(): React.JSX.Element {
  return (
    <svg {...commun} width={14} height={14}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconeMenu(): React.JSX.Element {
  return (
    <svg {...commun} width={20} height={20}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function IconeFermer(): React.JSX.Element {
  return (
    <svg {...commun} width={20} height={20}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
