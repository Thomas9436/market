/**
 * Formatages partagés par les onglets du dashboard. Ils sont ici, et pas dans
 * les composants, pour que « 14:00 » et « 1 234 » s'écrivent pareil dans les
 * cinq onglets.
 */

/** Nombre entier avec séparateur de milliers (espace insécable en français). */
export function formatNombre(valeur: number | null | undefined): string {
  if (valeur === null || valeur === undefined || !Number.isFinite(valeur)) return "—";
  return new Intl.NumberFormat("fr-FR").format(valeur);
}

/** Pourcentage à une décimale. `null` devient « — », jamais « 0 % ». */
export function formatPourcent(valeur: number | null | undefined): string {
  if (valeur === null || valeur === undefined || !Number.isFinite(valeur)) return "—";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(valeur)} %`;
}

/** Date et heure locales, à la minute. Les secondes n'intéressent personne ici. */
export function formatDateHeure(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Heure seule, à la minute. */
export function formatHeure(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Intervalle entre deux horodatages, écrit court : `21:30 → 21:45` quand les
 * deux bornes tombent le même jour, sinon les deux dates en entier. Une
 * fenêtre de 15 minutes n'a pas besoin de porter deux fois la date du jour :
 * la colonne débordait du panneau pour rien.
 */
export function formatIntervalle(
  debut: string | null | undefined,
  fin: string | null | undefined,
): string {
  if (!debut || !fin) return "—";
  const a = new Date(debut);
  const b = new Date(fin);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "—";
  const memeJour = a.toDateString() === b.toDateString();
  return memeJour
    ? `${formatDateHeure(debut)} → ${formatHeure(fin)}`
    : `${formatDateHeure(debut)} → ${formatDateHeure(fin)}`;
}

/** Âge d'un horodatage, en clair : c'est la FRAÎCHEUR du chiffre affiché. */
export function formatAnciennete(iso: string | null | undefined): string {
  if (!iso) return "fraîcheur inconnue";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "fraîcheur inconnue";
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const heures = Math.round(minutes / 60);
  if (heures < 24) return `il y a ${heures} h`;
  return `il y a ${Math.round(heures / 24)} j`;
}

/**
 * Fraîcheur d'un relevé, pour le pastille d'un encadré.
 *
 * Un chiffre publié il y a deux jours n'est pas faux, il est **périmé** — et
 * c'est exactement le genre de détail qui fait dire au jury « vos chiffres sont
 * écrits en dur ». La pastille passe donc à l'orange au-delà du seuil, et au
 * rouge au-delà de quatre fois le seuil, plutôt que de rester verte quoi qu'il
 * arrive.
 *
 * `seuilMinutes` dépend de l'origine : un flux Kafka se recalcule en continu
 * (60 min est déjà beaucoup), un job batch tourne une fois par jour.
 */
export function niveauFraicheur(
  iso: string | null | undefined,
  seuilMinutes: number,
): "ok" | "alerte" | "critique" | "inconnu" {
  if (!iso) return "inconnu";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "inconnu";
  const minutes = (Date.now() - date.getTime()) / 60_000;
  if (minutes <= seuilMinutes) return "ok";
  if (minutes <= seuilMinutes * 4) return "alerte";
  return "critique";
}

/** Date du jour au format `YYYY-MM-DD`, dans le fuseau du navigateur. */
export function aujourdHui(): string {
  const maintenant = new Date();
  const mois = String(maintenant.getMonth() + 1).padStart(2, "0");
  const jour = String(maintenant.getDate()).padStart(2, "0");
  return `${maintenant.getFullYear()}-${mois}-${jour}`;
}
