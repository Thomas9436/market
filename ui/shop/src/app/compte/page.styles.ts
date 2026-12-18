import { css, type Theme } from "@emotion/react";

export const main = (theme: Theme) => css`
  max-width: ${theme.market.contentMaxWidth}px;
  margin: 0 auto;
  padding: ${theme.spacing(4, 3, 8)};

  ${theme.breakpoints.down("sm")} {
    padding: ${theme.spacing(2, 2, 6)};
  }
`;

export const titre = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(1)};
  font-family: ${theme.typography.h2.fontFamily};
  font-size: clamp(1.75rem, 3.5vw, 2.5rem);
  font-weight: 400;
  letter-spacing: -0.015em;
`;

export const sousTitre = (theme: Theme) => css`
  margin: 0 0 ${theme.spacing(4)};
  color: ${theme.palette.text.secondary};
`;

export const layout = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(280px, 340px) minmax(0, 1fr);
  gap: ${theme.spacing(4)};
  align-items: start;

  ${theme.breakpoints.down("md")} {
    grid-template-columns: 1fr;
  }
`;

export const carte = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
  padding: ${theme.spacing(3)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.background.paper};
  box-shadow: ${theme.market.shadow.card};
`;

export const identite = (theme: Theme) => css`
  display: flex;
  align-items: center;
  gap: ${theme.spacing(2)};
`;

/** Pastille avec les initiales : évite une photo de profil qui n'existe pas. */
export const initiales = (theme: Theme) => css`
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 50%;
  background: ${theme.palette.primary.main};
  color: ${theme.palette.primary.contrastText};
  font-family: ${theme.typography.h2.fontFamily};
  font-size: 1.25rem;
`;

export const nom = (theme: Theme) => css`
  margin: 0;
  font-size: 1.0625rem;
  font-weight: 600;
`;

export const email = (theme: Theme) => css`
  margin: 0;
  font-size: 0.875rem;
  color: ${theme.palette.text.secondary};
  word-break: break-all;
`;

export const bloc = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1)};
  padding-top: ${theme.spacing(2)};
  border-top: 1px solid ${theme.palette.divider};
`;

export const etiquette = (theme: Theme) => css`
  margin: 0;
  font-size: 0.6875rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: ${theme.palette.text.secondary};
`;

export const puces = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.spacing(0.75)};
  margin: 0;
  padding: 0;
  list-style: none;
`;

export const note = (theme: Theme) => css`
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.6;
  color: ${theme.palette.text.secondary};
`;

export const section = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(2)};
`;

export const sectionTitre = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h3.fontFamily};
  font-size: 1.25rem;
  font-weight: 400;
`;

/** La commande en cours, mise en avant : c'est ce qu'on vient voir. */
export const enCours = (theme: Theme) => css`
  padding: ${theme.spacing(3)};
  border: 1px solid ${theme.palette.primary.main}44;
  border-radius: ${theme.market.radius.lg}px;
  background: ${theme.palette.primary.main}08;
`;

export const enCoursEntete = (theme: Theme) => css`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: ${theme.spacing(1)};
`;

export const reference = (theme: Theme) => css`
  margin: 0;
  font-family: ${theme.typography.h3.fontFamily};
  font-size: 1.125rem;
  font-weight: 400;
`;

export const liste = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  gap: ${theme.spacing(1)};
  margin: 0;
  padding: 0;
  list-style: none;
`;

export const ligne = (theme: Theme) => css`
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) auto minmax(0, 1fr) auto;
  align-items: center;
  gap: ${theme.spacing(2)};
  padding: ${theme.spacing(1.5, 2)};
  border: 1px solid ${theme.palette.divider};
  border-radius: ${theme.market.radius.md}px;
  background: ${theme.palette.background.paper};
  text-decoration: none;
  color: inherit;
  transition: border-color ${theme.market.motion}, transform ${theme.market.motion};

  &:hover,
  &:focus-visible {
    border-color: ${theme.palette.primary.main};
    transform: translateY(-1px);
  }

  ${theme.breakpoints.down("sm")} {
    grid-template-columns: 1fr auto;
    row-gap: ${theme.spacing(0.5)};
  }
`;

export const ligneRef = (theme: Theme) => css`
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 0.9375rem;
`;

export const ligneDate = (theme: Theme) => css`
  font-size: 0.8125rem;
  color: ${theme.palette.text.secondary};
`;

export const ligneTotal = (theme: Theme) => css`
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: right;
`;

export const statut = (ton: "attente" | "succes" | "echec") => (theme: Theme) => css`
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: ${theme.spacing(0.25, 1.25)};
  border-radius: ${theme.market.radius.pill}px;
  font-size: 0.75rem;
  font-weight: 600;
  background: ${ton === "succes"
    ? `${theme.palette.success.main}1A`
    : ton === "echec"
      ? `${theme.palette.error.main}1A`
      : `${theme.palette.warning.main}1A`};
  color: ${ton === "succes"
    ? theme.palette.success.dark
    : ton === "echec"
      ? theme.palette.error.dark
      : theme.palette.warning.dark};
`;

export const vide = (theme: Theme) => css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: ${theme.spacing(2)};
  padding: ${theme.spacing(4)};
  border: 1px dashed ${theme.palette.divider};
  border-radius: ${theme.market.radius.lg}px;
  color: ${theme.palette.text.secondary};
`;
