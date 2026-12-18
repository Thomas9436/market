import * as styles from "./RankedBars.styles";
import type { RankedBarsProps } from "./RankedBars.types";

/**
 * Classement en barres horizontales (meilleurs produits, entrepôts, canaux).
 *
 * Barres plutôt que camembert : on compare des longueurs alignées sur la même
 * origine, ce que l'œil fait bien, et le libellé tient en entier à gauche.
 * Chaque barre porte sa valeur écrite : aucun chiffre ne dépend du survol.
 */
export function RankedBars({ lignes, titre, vide = "Aucune donnée." }: RankedBarsProps): React.JSX.Element {
  if (lignes.length === 0) return <p css={styles.vide}>{vide}</p>;
  const maximum = Math.max(...lignes.map((l) => l.valeur), 1);

  return (
    <ol css={styles.liste} aria-label={titre}>
      {lignes.map((l) => (
        <li key={l.cle} css={styles.ligne} title={`${l.libelle} — ${l.etiquette}`}>
          <span css={styles.libelle}>
            {l.libelle}
            {l.detail ? <span css={styles.detail}> · {l.detail}</span> : null}
          </span>
          <span css={styles.etiquette}>{l.etiquette}</span>
          <span css={styles.rail} aria-hidden>
            <span css={styles.barre((l.valeur / maximum) * 100)} />
          </span>
        </li>
      ))}
    </ol>
  );
}
