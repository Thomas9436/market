import { DataTable } from "@/features/dashboard/DataTable";
import * as styles from "./HourlyOrdersChart.styles";
import type { HourlyOrdersChartProps } from "./HourlyOrdersChart.types";

/**
 * Commandes par heure. Barres en CSS pur : une bibliothèque de graphiques
 * apporterait ici 150 ko pour dessiner des rectangles.
 *
 * L'heure affichée est celle que l'API envoie (`hourStart` porte son décalage),
 * et le fuseau est écrit sous le graphique : « 14 h » sans fuseau n'est pas une
 * information vérifiable.
 *
 * Le tableau sous le graphique n'est pas un doublon : c'est la version lisible
 * par un lecteur d'écran, et celle qu'on lit quand on veut le chiffre exact.
 */
const UNE_HEURE_MS = 3_600_000;

/**
 * Rebouche les heures creuses ENTRE la première et la dernière heure reçues.
 *
 * L'API ne renvoie que les heures où une commande a été vue. Sans ce
 * remplissage, deux commandes à 9 h et 17 h donnaient deux barres collées,
 * comme s'il s'était passé la même chose dans la journée. On ne complète
 * jamais AVANT la première heure ni APRÈS la dernière : le flux ne couvre que
 * depuis la mise en route de Kafka, et afficher « 0 commande » sur une heure
 * que personne n'a observée serait une affirmation fausse.
 */
function completerLesHeuresCreuses(
  heures: HourlyOrdersChartProps["heures"],
): HourlyOrdersChartProps["heures"] {
  if (heures.length < 2) return heures;
  const triees = [...heures].sort(
    (a, b) => new Date(a.hourStart).getTime() - new Date(b.hourStart).getTime(),
  );
  const connues = new Map(
    triees.map((heure) => [new Date(heure.hourStart).getTime(), heure.orderCount]),
  );
  const premiere = triees[0];
  const derniere = triees[triees.length - 1];
  if (!premiere || !derniere) return heures;
  const debut = new Date(premiere.hourStart).getTime();
  const fin = new Date(derniere.hourStart).getTime();
  const completes: HourlyOrdersChartProps["heures"][number][] = [];
  for (let instant = debut; instant <= fin; instant += UNE_HEURE_MS) {
    completes.push({
      hourStart: new Date(instant).toISOString(),
      orderCount: connues.get(instant) ?? 0,
    });
  }
  return completes;
}

export function HourlyOrdersChart({
  heures: recues,
  timezone,
}: HourlyOrdersChartProps): React.JSX.Element {
  if (recues.length === 0) {
    return <p css={styles.pied}>Aucune commande sur la journée observée.</p>;
  }

  const heures = completerLesHeuresCreuses(recues);
  const maximum = Math.max(...heures.map((h) => h.orderCount), 1);
  const total = heures.reduce((somme, heure) => somme + heure.orderCount, 0);
  const libelle = (iso: string): string =>
    new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", timeZone: timezone });

  // Journée entière, de 0 h à 23 h : une heure reçue (ou rebouchée entre deux
  // heures reçues) devient une barre ; une heure hors de la plage observée
  // reste une case VIDE, hachurée, et n'est jamais dessinée comme un zéro.
  // Avant, une journée d'une seule heure donnait une barre perdue à gauche
  // d'un grand panneau blanc, sans repère de l'heure qu'il était.
  const heureDuJour = (iso: string): number =>
    Number(
      new Date(iso).toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: timezone }),
    );
  const parHeure = new Map(heures.map((h) => [heureDuJour(h.hourStart), h]));
  const cases = Array.from({ length: 24 }, (_, h) => ({ h, heure: parHeure.get(h) }));

  return (
    <>
      <div css={styles.cadre}>
        <div css={styles.graduations} aria-hidden>
          <span css={styles.graduation(100)}>{maximum}</span>
          <span css={styles.graduation(50)}>{Math.round(maximum / 2)}</span>
          <span css={styles.graduation(0)}>0</span>
        </div>
        <div css={styles.tracé}>
          <div css={styles.repere(100)} />
          <div css={styles.repere(50)} />
          <div css={styles.repere(0)} />
          <div css={styles.graphique} role="presentation">
            {cases.map(({ h, heure }) => (
              <div key={h} css={styles.colonne}>
                {heure ? (
                  <div
                    css={styles.barre(
                      (heure.orderCount / maximum) * 100,
                      heure.orderCount === maximum,
                    )}
                    title={`${libelle(heure.hourStart)} — ${heure.orderCount} commande(s)`}
                  >
                    {heure.orderCount > 0 && <span css={styles.valeur}>{heure.orderCount}</span>}
                  </div>
                ) : (
                  <div css={styles.nonObservee} title={`${String(h).padStart(2, "0")} h — non observée par le flux`} />
                )}
              </div>
            ))}
          </div>
        </div>
        <div />
        <div css={styles.axeDesHeures} aria-hidden>
          {cases.map(({ h }) => (
            <span key={h}>{h % 3 === 0 ? `${String(h).padStart(2, "0")} h` : ""}</span>
          ))}
        </div>
      </div>
      <p css={styles.legende} aria-hidden>
        <span css={styles.puceBarre} /> commandes vues par le flux
        <span css={styles.puceVide} /> heure non observée (avant le démarrage du flux, ou à venir)
      </p>
      <p css={styles.pied}>
        Heures en {timezone}, telles que l&apos;API les renvoie. {heures.length} heure(s)
        observée(s), {total} commande(s) au total, pointe à {maximum} sur une heure.
      </p>
      <details css={styles.volet}>
        <summary>Voir les valeurs heure par heure</summary>
        <DataTable
          legende="Commandes par heure"
          cle={(ligne) => ligne.hourStart}
          lignes={heures}
          colonnes={[
            { titre: "Heure", cellule: (ligne) => libelle(ligne.hourStart) },
            { titre: "Commandes", nombre: true, cellule: (ligne) => ligne.orderCount },
          ]}
        />
      </details>
    </>
  );
}
