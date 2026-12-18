import { createTheme } from "@mui/material/styles";
import type {} from "./theme.types";

const DISPLAY = 'var(--font-display), "Iowan Old Style", Georgia, serif';
const BODY = 'var(--font-body), system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * Thème unique de la boutique. Direction : papier chaud, vert profond, titrage
 * en serif — un ton éditorial plutôt que « boutique en ligne générique ».
 *
 * Tout composant lit SES couleurs et SES espacements ici : aucune valeur en dur
 * dans les fichiers de style, pour que le site reste cohérent et que le mode
 * sombre suive automatiquement.
 */
export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "data-mui-color-scheme" },
  colorSchemes: {
    light: {
      palette: {
        // Vert profond : la couleur de marque. Assez sombre pour que le blanc
        // dessus reste lisible (contraste AA sur les boutons pleins).
        primary: { main: "#14543B", dark: "#0E3F2C", light: "#2E7A5B", contrastText: "#FFFFFF" },
        // Terre cuite : réservée aux accents rares (promos, ruptures).
        secondary: { main: "#B0512A", contrastText: "#FFFFFF" },
        success: { main: "#1F7A4D" },
        warning: { main: "#9A6314" },
        error: { main: "#A32B22" },
        // Fond légèrement chaud : moins clinique qu'un blanc pur.
        background: { default: "#FAF8F5", paper: "#FFFFFF" },
        text: { primary: "#15171A", secondary: "#6B6560" },
        divider: "#E7E2DA",
      },
    },
    dark: {
      palette: {
        primary: { main: "#63C898", dark: "#4BA87C", light: "#8FDCB5", contrastText: "#06150E" },
        secondary: { main: "#E09B74", contrastText: "#1A0D06" },
        success: { main: "#63C898" },
        warning: { main: "#D6A444" },
        error: { main: "#E8796E" },
        background: { default: "#0D0F11", paper: "#15181B" },
        text: { primary: "#F2F0EC", secondary: "#A49E96" },
        divider: "#262A2E",
      },
    },
  },
  market: {
    radius: { sm: 8, md: 12, lg: 20, pill: 999 },
    contentMaxWidth: 1280,
    // Ombres TEINTÉES (brun chaud) et très basses : une carte doit se détacher
    // sans avoir l'air de flotter.
    shadow: {
      card: "0 1px 2px rgba(31, 24, 16, 0.04)",
      cardHover: "0 12px 32px -12px rgba(31, 24, 16, 0.18), 0 2px 6px rgba(31, 24, 16, 0.05)",
      header: "0 1px 0 rgba(31, 24, 16, 0.07)",
    },
    motion: "180ms cubic-bezier(0.22, 0.61, 0.36, 1)",
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: BODY,
    // Titres en serif : graisse 400, interlignage serré, légère chasse négative.
    h1: {
      fontFamily: DISPLAY,
      fontWeight: 400,
      fontSize: "clamp(2.5rem, 6vw, 4rem)",
      lineHeight: 1.04,
      letterSpacing: "-0.02em",
    },
    h2: {
      fontFamily: DISPLAY,
      fontWeight: 400,
      fontSize: "clamp(1.75rem, 3.5vw, 2.5rem)",
      lineHeight: 1.12,
      letterSpacing: "-0.015em",
    },
    h3: {
      fontFamily: DISPLAY,
      fontWeight: 400,
      fontSize: "1.3125rem",
      lineHeight: 1.2,
      letterSpacing: "-0.01em",
    },
    // Sous-titre de section : sans, pour trancher avec le serif.
    subtitle1: { fontSize: "1.0625rem", lineHeight: 1.6, fontWeight: 400 },
    body1: { fontSize: "0.9375rem", lineHeight: 1.65 },
    body2: { fontSize: "0.875rem", lineHeight: 1.6 },
    // Surlignage : petites capitales espacées, pour les marques et les rubriques.
    overline: {
      fontSize: "0.6875rem",
      fontWeight: 600,
      letterSpacing: "0.14em",
      textTransform: "uppercase",
      lineHeight: 1.4,
    },
    button: { fontWeight: 600, letterSpacing: "0.01em", textTransform: "none" },
  },
});
