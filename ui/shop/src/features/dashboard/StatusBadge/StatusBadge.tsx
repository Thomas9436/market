import * as styles from "./StatusBadge.styles";
import type { StatusBadgeProps } from "./StatusBadge.types";

/**
 * Pastille d'état. Quand le texte affiché est une traduction (« Payée »), le
 * code exact renvoyé par le serveur (`PAID`) reste lisible au survol : l'écran
 * parle français sans cacher la valeur vérifiable.
 */
export function StatusBadge({ children, niveau, code }: StatusBadgeProps): React.JSX.Element {
  return (
    <span css={styles.badge(niveau)} title={code} data-code={code}>
      {children}
    </span>
  );
}
