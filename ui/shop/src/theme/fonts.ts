import { Instrument_Serif, Inter } from "next/font/google";

/**
 * Deux familles, deux rôles — c'est ce qui donne son caractère à la boutique :
 *  - un SERIF de titrage pour les titres (ton éditorial, maisons de mode) ;
 *  - une SANS très lisible pour l'interface, les prix et les libellés.
 *
 * `next/font` télécharge les fichiers AU BUILD et les sert depuis notre
 * domaine : aucune requête vers Google côté navigateur (consigne « tout en
 * local »), et aucun décalage de mise en page au chargement.
 */
export const fontDisplay = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-display",
});

export const fontBody = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-body",
});
