"use client";

import { ProductVisual, Stars } from "@/design-system";
import { AddToCart } from "@/features/panier/AddToCart";
import { formatPriceCents } from "@/utils/price";
import { AvailabilityBadge } from "../AvailabilityBadge";
import * as styles from "./ProductDetail.styles";
import type { ProductDetailProps } from "./ProductDetail.types";

/**
 * Les clés d'attributs sont en anglais dans MongoDB (`max_power_w`) : ce sont
 * des IDENTIFIANTS, et la règle du projet est de les laisser en anglais. Seul
 * l'affichage est traduit, ici, pour les clés que le catalogue utilise
 * réellement. Une clé inconnue retombe sur son nom lisible plutôt que de
 * disparaître : mieux vaut « sensors » que rien.
 */
const LIBELLES: Record<string, string> = {
  battery_days: "Autonomie (jours)",
  battery_hours: "Autonomie (heures)",
  capacity_mah: "Capacité (mAh)",
  color: "Couleur",
  compatible_with: "Compatible avec",
  connectivity: "Connectivité",
  gender: "Genre",
  gps: "GPS",
  laptop_max_inches: "Ordinateur jusqu'à (pouces)",
  length_m: "Longueur (m)",
  magsafe: "MagSafe",
  material: "Matière",
  max_power_w: "Puissance maximale (W)",
  noise_cancelling: "Réduction de bruit",
  ports: "Ports",
  power_w: "Puissance (W)",
  protocol: "Protocole",
  sensors: "Capteurs",
  sizes_available: "Tailles disponibles",
  voice_assistants: "Assistants vocaux",
  volume_l: "Volume (L)",
  water_resistance: "Résistance à l'eau",
  water_resistance_atm: "Résistance à l'eau (ATM)",
  waterproof: "Étanche",
  weight_g: "Poids (g)",
  weight_kg: "Poids (kg)",
};

function libelle(cle: string): string {
  const connu = LIBELLES[cle];
  if (connu) return connu;
  const lisible = cle.replace(/[_-]+/g, " ");
  return lisible.charAt(0).toUpperCase() + lisible.slice(1);
}

function valeur(v: unknown): string {
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  if (v === null || v === undefined) return "—";
  return String(v);
}

/**
 * Fiche produit. UI pure : la disponibilité lui est passée en props, c'est la
 * page qui la charge (hook useAvailability).
 */
export function ProductDetail({
  product,
  availability,
  availabilityLoading = false,
}: ProductDetailProps): React.JSX.Element {
  const attributs = Object.entries(product.attributes ?? {});
  const epuise = availability.level === "out-of-stock";

  return (
    <article>
      <div css={styles.layout}>
        <ProductVisual product={product} size="hero" />

        <div css={styles.buy}>
          <div>
            <p css={styles.brand}>
              {product.brand} · {product.category}
              {product.subcategory ? ` · ${product.subcategory}` : ""}
            </p>
            <h1 css={styles.title}>{product.name}</h1>
            <p css={styles.sku}>Référence {product.sku}</p>
          </div>

          {product.rating ? (
            <Stars value={product.rating.average} count={product.rating.count} />
          ) : null}

          <p css={styles.price}>{formatPriceCents(product.priceCents, product.currency)}</p>

          <AvailabilityBadge availability={availability} loading={availabilityLoading} />

          {product.description ? <p css={styles.description}>{product.description}</p> : null}

          {/* La quantité maximale vient du stock réel, pas d'une constante :
              on ne laisse pas commander ce que les entrepôts n'ont pas. */}
          <AddToCart product={product} soldOut={epuise} available={availability.available} />

          {product.tags.length > 0 ? (
            <ul css={styles.tags} aria-label="Étiquettes">
              {product.tags.map((etiquette) => (
                <li key={etiquette} css={styles.tag}>
                  {etiquette}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      {attributs.length > 0 ? (
        <section css={styles.specs}>
          <h2 css={styles.specsTitle}>Caractéristiques</h2>
          <dl css={styles.specsList}>
            {attributs.map(([cle, v]) => (
              <div key={cle} css={styles.specRow}>
                <dt>{libelle(cle)}</dt>
                <dd>{valeur(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </article>
  );
}
