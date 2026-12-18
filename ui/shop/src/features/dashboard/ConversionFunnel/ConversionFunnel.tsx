import * as styles from "./ConversionFunnel.styles";
import type { ConversionFunnelProps } from "./ConversionFunnel.types";

/**
 * Entonnoir de conversion : les étapes en barres, chacune rapportée à la
 * première. Les chiffres étaient déjà servis par
 * `GET /v1/dashboard/shop-activity` mais seul le taux d'abandon s'affichait :
 * on lisait le résultat sans voir d'où il venait.
 *
 * Le pourcentage est calculé ici, à partir des effectifs rendus par l'API —
 * aucun chiffre n'est écrit à la main.
 */
export function ConversionFunnel({ etapes }: ConversionFunnelProps): React.JSX.Element | null {
  const reference = etapes[0]?.valeur ?? 0;
  if (etapes.length === 0 || reference <= 0) return null;

  return (
    <ul css={styles.liste}>
      {etapes.map((etape) => {
        const part = (etape.valeur / reference) * 100;
        return (
          <li key={etape.libelle} css={styles.etape}>
            <div css={styles.entete}>
              <span>{etape.libelle}</span>
              <span css={styles.chiffre}>
                {etape.valeur.toLocaleString("fr-FR")} · {part.toFixed(1).replace(".", ",")} %
              </span>
            </div>
            <div css={styles.piste}>
              <div css={styles.remplissage(part)} />
            </div>
            <span css={styles.detail}>{etape.detail}</span>
          </li>
        );
      })}
    </ul>
  );
}
