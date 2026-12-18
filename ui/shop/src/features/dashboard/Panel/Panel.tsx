import * as styles from "./Panel.styles";
import type { PanelProps } from "./Panel.types";

/** Encadré d'un indicateur, avec son titre et la **provenance** de son chiffre. */
export function Panel({ titre, source, actions, children }: PanelProps): React.JSX.Element {
  return (
    <section css={styles.bloc}>
      <header css={styles.entete}>
        <div>
          <h2 css={styles.titre}>{titre}</h2>
          {source ? <p css={styles.source}>{source}</p> : null}
        </div>
        {actions ? <div css={styles.actions}>{actions}</div> : null}
      </header>
      <div css={styles.corps}>{children}</div>
    </section>
  );
}
