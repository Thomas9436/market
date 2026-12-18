import { css, type Theme } from "@emotion/react";

export const barre = (theme: Theme) => css`
  display: flex;
  gap: ${theme.spacing(0.5)};
  overflow-x: auto;
  border-bottom: 1px solid ${theme.palette.divider};
`;

export const onglet =
  (actif: boolean) =>
  (theme: Theme) => css`
    position: relative;
    padding: ${theme.spacing(1.25, 1.75)};
    color: ${actif ? theme.palette.text.primary : theme.palette.text.secondary};
    font-size: 0.875rem;
    font-weight: ${actif ? 600 : 500};
    text-decoration: none;
    white-space: nowrap;
    transition: color ${theme.market.motion};

    /* Le soulignement est un pseudo-élément et non une bordure : il se pose
       SUR la bordure du conteneur, sans décaler le texte d'un pixel. */
    &::after {
      content: "";
      position: absolute;
      inset: auto 0 -1px;
      height: 2px;
      background: ${actif ? theme.palette.primary.main : "transparent"};
    }

    &:hover {
      color: ${theme.palette.text.primary};
    }
  `;
