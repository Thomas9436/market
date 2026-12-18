import { css, type Theme } from "@emotion/react";
import type { Niveau } from "./StatusBadge.types";

const COULEURS: Record<Niveau, (theme: Theme) => string> = {
  ok: (theme) => theme.palette.success.main,
  alerte: (theme) => theme.palette.warning.main,
  critique: (theme) => theme.palette.error.main,
  inconnu: (theme) => theme.palette.text.secondary,
};

export const badge =
  (niveau: Niveau) =>
  (theme: Theme) => css`
    display: inline-flex;
    align-items: center;
    gap: ${theme.spacing(0.625)};
    padding: ${theme.spacing(0.25, 1)};
    border-radius: ${theme.market.radius.pill}px;
    background: color-mix(in srgb, ${COULEURS[niveau](theme)} 12%, transparent);
    color: ${COULEURS[niveau](theme)};
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    white-space: nowrap;

    /* La pastille double la couleur par une forme : un écran lu en noir et
       blanc, ou par un daltonien, garde l'information. */
    &::before {
      content: "";
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
    }
  `;
