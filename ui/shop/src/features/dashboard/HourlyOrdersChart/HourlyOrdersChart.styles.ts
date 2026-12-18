import { css, type Theme } from "@emotion/react";

/** Hauteur de la zone de tracé, partagée par les barres et les repères. */
const HAUTEUR = 190;

export const cadre = (theme: Theme) => css`
  position: relative;
  /* Colonne des graduations + zone de tracé. */
  display: grid;
  grid-template-columns: ${theme.spacing(5)} 1fr;
  align-items: stretch;
  margin-top: ${theme.spacing(2)};
`;

/** Échelle verticale : trois graduations, 0 / moitié / maximum. */
export const graduations = (theme: Theme) => css`
  position: relative;
  height: ${HAUTEUR}px;
  color: ${theme.palette.text.secondary};
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
`;

export const graduation = (hauteurPct: number) => css`
  position: absolute;
  right: 6px;
  bottom: calc(${hauteurPct}% - 0.55em);
`;

export const tracé = css`
  position: relative;
  height: ${HAUTEUR}px;
`;

/**
 * Lignes de repère. Sans elles, une barre ne dit que « plus grande que
 * l'autre » : le jury ne peut pas lire une valeur sur un aplat.
 */
export const repere = (hauteurPct: number) => (theme: Theme) => css`
  position: absolute;
  left: 0;
  right: 0;
  bottom: ${hauteurPct}%;
  border-top: 1px ${hauteurPct === 0 ? "solid" : "dashed"} ${theme.palette.divider};
`;

export const graphique = (theme: Theme) => css`
  position: absolute;
  inset: 0;
  display: grid;
  /* Vingt-quatre colonnes fixes : la journée entière, toujours au même endroit. */
  grid-template-columns: repeat(24, minmax(0, 1fr));
  align-items: end;
  gap: ${theme.spacing(0.5)};
  padding: 0 ${theme.spacing(0.5)};
`;

export const colonne = css`
  display: grid;
  grid-template-rows: 1fr;
  align-items: end;
  justify-items: center;
  height: 100%;
`;

export const barre =
  (hauteurPct: number, laPlusHaute: boolean) =>
  (theme: Theme) => css`
    position: relative;
    width: 100%;
    max-width: 32px;
    /* Un minimum de 3 px : une heure à 1 commande doit rester visible, sinon
       le graphique laisse croire qu'il ne s'est rien passé. */
    height: max(3px, ${hauteurPct}%);
    border-radius: ${theme.market.radius.sm}px ${theme.market.radius.sm}px 2px 2px;
    background: ${laPlusHaute ? theme.palette.primary.main : theme.palette.primary.light};
    transition: height ${theme.market.motion};
  `;

/** Valeur posée au-dessus de la barre : le chiffre exact sans survol. */
export const valeur = (theme: Theme) => css`
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  margin-bottom: 4px;
  color: ${theme.palette.text.primary};
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

/** Les heures, sous l'axe : une ligne à part, alignée sur les colonnes. */
export const axeDesHeures = (theme: Theme) => css`
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  gap: ${theme.spacing(0.5)};
  padding: ${theme.spacing(0.75)} ${theme.spacing(0.5)} 0;
  white-space: nowrap;
  color: ${theme.palette.text.secondary};
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
`;

export const pied = (theme: Theme) => css`
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;

/**
 * Le tableau devient un volet repliable : affiché en permanence, il répétait
 * le graphique ligne pour ligne et poussait le reste de l'écran vers le bas.
 * Replié, il reste dans le DOM, donc lisible par un lecteur d'écran et par
 * quiconque veut le chiffre exact.
 */
export const volet = (theme: Theme) => css`
  margin-top: ${theme.spacing(2)};

  > summary {
    cursor: pointer;
    color: ${theme.palette.text.secondary};
    font-size: 0.8125rem;
    padding: ${theme.spacing(0.5, 0)};

    &:hover {
      color: ${theme.palette.text.primary};
    }
  }
`;

/** Heure hors de la plage observée : une case vide, pas une barre à zéro. */
export const nonObservee = (theme: Theme) => css`
  width: 100%;
  max-width: 32px;
  height: 100%;
  border-radius: ${theme.market.radius.sm}px;
  background: repeating-linear-gradient(
    -45deg,
    transparent 0 5px,
    color-mix(in srgb, ${theme.palette.divider} 70%, transparent) 5px 6px
  );
  opacity: 0.6;
`;

export const legende = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${theme.spacing(0.75)};
  margin: ${theme.spacing(2, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
`;

export const puceBarre = (theme: Theme) => css`
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: ${theme.palette.primary.main};
`;

export const puceVide = (theme: Theme) => css`
  width: 10px;
  height: 10px;
  margin-left: ${theme.spacing(1.5)};
  border-radius: 3px;
  border: 1px solid ${theme.palette.divider};
  background: repeating-linear-gradient(-45deg, transparent 0 2px, ${theme.palette.divider} 2px 3px);
`;
