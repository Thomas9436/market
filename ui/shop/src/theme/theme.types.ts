import type { Theme as MuiTheme } from "@mui/material/styles";

/**
 * Sans cette augmentation, le `theme` reçu dans un `css` d'Emotion est typé
 * comme un objet VIDE : `theme.palette` et `theme.spacing` ne compilent pas.
 * C'est le branchement officiel MUI <-> Emotion côté types.
 */
declare module "@emotion/react" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface Theme extends MuiTheme {}
}

/** Jetons de design propres à Market, en plus de ceux de MUI. */
export interface MarketTokens {
  radius: {
    /** Puces, petits badges. */
    sm: number;
    /** Champs, boutons. */
    md: number;
    /** Cartes, visuels produit. */
    lg: number;
    /** Boutons d'action principale, puces de filtre. */
    pill: number;
  };
  /** Largeur maximale du contenu d'une page. */
  contentMaxWidth: number;
  /** Ombres chaudes et discrètes : jamais de gris bleuté. */
  shadow: {
    card: string;
    cardHover: string;
    header: string;
  };
  /** Transition commune, pour que tout bouge à la même vitesse. */
  motion: string;
}

declare module "@mui/material/styles" {
  interface Theme {
    market: MarketTokens;
  }
  interface ThemeOptions {
    market?: MarketTokens;
  }
}
