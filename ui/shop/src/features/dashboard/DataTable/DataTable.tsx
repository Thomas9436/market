import * as styles from "./DataTable.styles";
import type { DataTableProps } from "./DataTable.types";

/**
 * Tableau de données générique. Il n'appelle rien et ne formate rien : les
 * cellules sont fournies par l'appelant, qui est le seul à savoir si un entier
 * est un nombre d'unités, des centimes ou un pourcentage.
 */
export function DataTable<T>({
  colonnes,
  lignes,
  cle,
  vide = "Aucune ligne.",
  legende,
}: DataTableProps<T>): React.JSX.Element {
  if (lignes.length === 0) return <p css={styles.vide}>{vide}</p>;

  return (
    <div css={styles.cadre}>
      <table css={styles.table}>
        <caption>{legende}</caption>
        <thead>
          <tr>
            {colonnes.map((colonne) => (
              <th key={colonne.titre} scope="col" css={colonne.nombre ? styles.nombre : undefined}>
                {colonne.titre}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne) => (
            <tr key={cle(ligne)}>
              {colonnes.map((colonne) => (
                <td key={colonne.titre} css={colonne.nombre ? styles.nombre : undefined}>
                  {colonne.cellule(ligne)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
