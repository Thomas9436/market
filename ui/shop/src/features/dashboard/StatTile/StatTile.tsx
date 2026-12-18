import * as styles from "./StatTile.styles";
import type { StatTileProps } from "./StatTile.types";

/** Un chiffre, son libellé, et ce qu'il faut savoir pour le lire. */
export function StatTile({
  libelle,
  valeur,
  detail,
  ton = "neutre",
}: StatTileProps): React.JSX.Element {
  return (
    <div css={styles.tuile(ton)}>
      <p css={styles.libelle}>{libelle}</p>
      <p css={styles.valeur}>{valeur}</p>
      {detail ? <p css={styles.detail}>{detail}</p> : null}
    </div>
  );
}
