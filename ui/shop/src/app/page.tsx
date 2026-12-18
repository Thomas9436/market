"use client";

import NextLink from "next/link";
import { useDeferredValue, useState } from "react";
import { ProductVisual } from "@/design-system";
import { CategoryFilter } from "@/features/catalogue/CategoryFilter";
import { ProductList } from "@/features/catalogue/ProductList";
import { useCategories } from "@/hooks/useCategories";
import { useProductFeed } from "@/hooks/useProductFeed";
import { useProducts } from "@/hooks/useProducts";
import type { Product } from "@/services/catalog.types";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./page.styles";

function unParRubrique(produits: Product[], combien: number): Product[] {
  const vus = new Set<string>();
  const choisis: Product[] = [];
  for (const produit of produits) {
    if (vus.has(produit.category)) continue;
    vus.add(produit.category);
    choisis.push(produit);
    if (choisis.length === combien) break;
  }
  return choisis;
}

export default function CataloguePage(): React.JSX.Element {
  const [saisie, setSaisie] = useState("");
  const [rubrique, setRubrique] = useState<string | undefined>(undefined);
  // useDeferredValue : on ne déclenche pas une requête à chaque touche frappée.
  const recherche = useDeferredValue(saisie.trim());

  const { categories } = useCategories();
  const flux = useProductFeed({ text: recherche, category: rubrique });
  // Mosaïque du bandeau : quatre VRAIS produits du catalogue, pas une image
  // d'illustration, pris dans quatre rubriques différentes pour montrer
  // l'étendue du catalogue. Elle ne suit pas les filtres, c'est une vitrine.
  const { products: premiers } = useProducts({ limit: 60 });
  const aLaUne = unParRubrique(premiers, 4);

  const effacerFiltres = (): void => {
    setSaisie("");
    setRubrique(undefined);
  };

  const nbProduits = categories.reduce((somme, c) => somme + c.total, 0);

  return (
    <main css={styles.main} id="contenu">
      <section css={styles.hero}>
        <div css={styles.heroText}>
          <p css={styles.eyebrow}>Market — sélection permanente</p>
          <h1 css={styles.title}>
            Du bon matériel, <span css={styles.titleAccent}>choisi</span> et décrit
            honnêtement.
          </h1>
          <p css={styles.lede}>
            Chaque fiche affiche son prix et sa disponibilité réelle, lus dans les bases de la
            plateforme au moment où vous regardez.
          </p>

          <form
            css={styles.search}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              document.getElementById("catalogue")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <svg css={styles.searchIcon} viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
            <input
              css={styles.searchInput}
              type="search"
              aria-label="Rechercher un produit"
              placeholder="Rechercher un casque, une marque, un câble…"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
            />
            {saisie ? (
              <button
                type="button"
                css={styles.searchClear}
                onClick={() => setSaisie("")}
                aria-label="Effacer la recherche"
              >
                ×
              </button>
            ) : null}
          </form>

          {nbProduits > 0 ? (
            <ul css={styles.facts} aria-label="Le catalogue en bref">
              <li>
                <strong>{nbProduits}</strong> références en vente
              </li>
              <li>
                <strong>{categories.length}</strong> rubriques
              </li>
              <li>Stock vérifié à chaque visite</li>
            </ul>
          ) : null}
        </div>

        {aLaUne.length === 4 ? (
          <div css={styles.mosaic} aria-label="À la une">
            {aLaUne.map((produit, i) => (
              <NextLink
                key={produit.productId}
                href={`/produit/${produit.productId}`}
                css={styles.tile(i)}
                aria-label={`${produit.name}, ${formatPriceCents(produit.priceCents, produit.currency)}`}
              >
                <ProductVisual product={produit} />
                <span css={styles.tileLabel}>
                  <span css={styles.tileName}>{produit.name}</span>
                  <span css={styles.tilePrice}>
                    {formatPriceCents(produit.priceCents, produit.currency)}
                  </span>
                </span>
              </NextLink>
            ))}
          </div>
        ) : (
          <div css={styles.mosaicPlaceholder} aria-hidden="true" />
        )}
      </section>

      <div css={styles.toolbar} id="catalogue">
        <div css={styles.toolbarInner}>
          <CategoryFilter categories={categories} value={rubrique} onChange={setRubrique} />
        </div>
      </div>

      <ProductList
        products={flux.products}
        total={flux.total}
        loading={flux.loading}
        error={flux.error}
        onRetry={flux.refetch}
        searchText={recherche}
        category={rubrique}
        onClearFilters={effacerFiltres}
        hasMore={flux.hasMore}
        loadingMore={flux.loadingMore}
        onLoadMore={flux.loadMore}
      />
    </main>
  );
}
