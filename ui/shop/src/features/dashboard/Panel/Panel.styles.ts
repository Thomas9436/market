import { css, type Theme } from "@emotion/react";

export const bloc = (theme: Theme) => css`
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.background.paper};
  box-shadow: ${theme.market.shadow.card};
  overflow: hidden;
`;

export const entete = (theme: Theme) => css`
  display: flex;
  align-items: flex-start;
  gap: ${theme.spacing(2)};
  padding: ${theme.spacing(2.5, 3, 2)};
  border-bottom: 1px solid ${theme.palette.divider};
`;

export const titre = (theme: Theme) => css`
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.01em;
`;

/**
 * La provenance du chiffre fait partie de l'écran, pas de la documentation :
 * un tableau de bord qui ne dit pas d'où vient sa donnée n'est pas vérifiable.
 */
export const source = (theme: Theme) => css`
  margin: ${theme.spacing(0.5, 0, 0)};
  color: ${theme.palette.text.secondary};
  font-size: 0.75rem;
  line-height: 1.5;
`;

export const actions = css`
  margin-left: auto;
  flex-shrink: 0;
`;

export const corps = (theme: Theme) => css`
  padding: ${theme.spacing(3)};
`;
