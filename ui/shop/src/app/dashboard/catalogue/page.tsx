"use client";

import { useDeferredValue, useState } from "react";
import { Button, Input } from "@/design-system";
import {
  DataTable,
  EtatRessource,
  Panel,
  ProductForm,
  StatusBadge,
} from "@/features/dashboard";
import { useCatalogueAdmin } from "@/hooks/useCatalogueAdmin";
import { formatDateHeure, formatNombre } from "@/utils/dashboard";
import { formatPriceCents } from "@/utils/price";
import * as styles from "./page.styles";

/**
 * Onglet 3 — Catalogue.
 *
 * Le seul onglet qui **écrit**. Tout passe par l'API GraphQL du catalogue
 * (MongoDB), avec le jeton de l'utilisateur : la lecture est ouverte à tous les
 * rôles du dashboard, l'écriture à `admin` et `catalog_manager` seulement. Un
 * `analyst` voit donc la liste et reçoit un **403** s'il tente une création —
 * ce n'est pas l'écran qui le décide, c'est la directive `@requireRoles` du
 * schéma.
 *
 * On **archive**, on ne supprime pas : un produit déjà commandé doit rester
 * lisible dans l'historique des commandes. La suppression définitive est
 * réservée à `admin` et refusée par le Stock si le produit a un historique.
 */
export default function CataloguePage(): React.JSX.Element {
  const [saisie, setSaisie] = useState("");
  // useDeferredValue : une requête GraphQL par pause de frappe, pas par touche.
  const recherche = useDeferredValue(saisie);
  const catalogue = useCatalogueAdmin(recherche);

  const [edite, setEdite] = useState<number | undefined>(undefined);
  // Le formulaire de création s'ouvre EN HAUT, à la demande : avant, il
  // vivait sous un tableau de 25 lignes et personne ne le trouvait.
  const [creation, setCreation] = useState(false);
  const [nouveauPrix, setNouveauPrix] = useState("");

  const enregistrerPrix = async (productId: number): Promise<void> => {
    const centimes = Math.round(Number(nouveauPrix.replace(",", ".")) * 100);
    if (!Number.isFinite(centimes) || centimes <= 0) return;
    await catalogue.modifier(productId, { priceCents: centimes });
    setEdite(undefined);
    setNouveauPrix("");
  };

  return (
    <div css={styles.colonnes}>
      {creation ? (
        <Panel
          titre="Nouveau produit"
          source="Mutation GraphQL createProduct — réservée à admin et catalog_manager (@requireRoles)"
          actions={
            <Button variant="ghost" onClick={() => setCreation(false)}>
              Fermer
            </Button>
          }
        >
          <ProductForm onCreer={catalogue.creer} envoi={catalogue.envoi} />
        </Panel>
      ) : null}

      <Panel
        titre="Produits"
        source="API GraphQL du catalogue — MongoDB catalog.products (recherche par index texte)"
        actions={
          catalogue.erreur ? undefined : (
            <StatusBadge niveau="ok">{`${formatNombre(catalogue.total)} produit(s)`}</StatusBadge>
          )
        }
      >
        <div css={styles.barre}>
          <div css={styles.recherche}>
            <Input
              label="Rechercher"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              hint="Nom, marque ou description (index texte MongoDB)"
            />
          </div>
          {creation ? null : (
            <Button
              variant="primary"
              onClick={() => {
                setCreation(true);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              + Nouveau produit
            </Button>
          )}
        </div>

        {catalogue.succes ? (
          <p css={styles.succes} role="status">
            {catalogue.succes}
          </p>
        ) : null}

        {catalogue.erreur && catalogue.produits.length === 0 ? (
          <EtatRessource
            chargement={catalogue.chargement}
            erreur={catalogue.erreur}
            recharger={catalogue.recharger}
          />
        ) : (
          <>
            {/* L'erreur d'une ÉCRITURE s'affiche au-dessus de la liste, qui
                reste utilisable : un 403 sur une création ne doit pas effacer
                les produits déjà chargés. */}
            {catalogue.erreur ? (
              <EtatRessource chargement={false} erreur={catalogue.erreur} />
            ) : null}

            <DataTable
              legende="Produits du catalogue"
              vide="Aucun produit pour cette recherche."
              cle={(ligne) => String(ligne.productId)}
              lignes={catalogue.produits}
              colonnes={[
                { titre: "Id", nombre: true, cellule: (ligne) => ligne.productId },
                {
                  titre: "Produit",
                  cellule: (ligne) => (
                    <span css={styles.produit}>
                      <span css={styles.nom}>{ligne.name}</span>
                      <span css={styles.sku}>{ligne.sku}</span>
                    </span>
                  ),
                },
                { titre: "Marque", cellule: (ligne) => ligne.brand },
                { titre: "Catégorie", cellule: (ligne) => ligne.category },
                {
                  titre: "Prix",
                  nombre: true,
                  cellule: (ligne) =>
                    edite === ligne.productId ? (
                      <Input
                        label="Nouveau prix (€)"
                        value={nouveauPrix}
                        onChange={(e) => setNouveauPrix(e.target.value)}
                      />
                    ) : (
                      formatPriceCents(ligne.priceCents, ligne.currency)
                    ),
                },
                {
                  titre: "Statut",
                  cellule: (ligne) => (
                    <StatusBadge
                      niveau={ligne.status === "active" ? "ok" : "inconnu"}
                      code={ligne.status}
                    >
                      {ligne.status === "active" ? "En vente" : "Archivé"}
                    </StatusBadge>
                  ),
                },
                { titre: "Modifié le", cellule: (ligne) => formatDateHeure(ligne.updatedAt) },
                {
                  titre: "Actions",
                  cellule: (ligne) => (
                    <span css={styles.actions}>
                      {edite === ligne.productId ? (
                        <>
                          <Button
                            variant="primary"
                            loading={catalogue.envoi}
                            onClick={() => enregistrerPrix(ligne.productId)}
                          >
                            Enregistrer
                          </Button>
                          <Button variant="ghost" onClick={() => setEdite(undefined)}>
                            Annuler
                          </Button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            css={styles.action}
                            onClick={() => {
                              setEdite(ligne.productId);
                              setNouveauPrix((ligne.priceCents / 100).toFixed(2));
                            }}
                          >
                            Modifier le prix
                          </button>
                          {ligne.status === "active" ? (
                            <button
                              type="button"
                              css={styles.actionDiscrete}
                              disabled={catalogue.envoi}
                              onClick={() => catalogue.archiver(ligne.productId)}
                            >
                              Archiver
                            </button>
                          ) : null}
                        </>
                      )}
                    </span>
                  ),
                },
              ]}
            />

            <p css={styles.note}>
              Les prix sont en <strong>centimes</strong> dans les deux bases ; l&apos;écran est le
              seul endroit qui divise par 100. « Archiver » passe le produit en{" "}
              <code>inactive</code> : il disparaît de la vitrine mais reste lisible dans
              l&apos;historique des commandes.
            </p>
          </>
        )}
      </Panel>

    </div>
  );
}
