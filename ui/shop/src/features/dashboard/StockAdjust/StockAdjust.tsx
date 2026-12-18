"use client";

import { useState } from "react";
import { Button, Input } from "@/design-system";
import type { LigneStock, MotifAjustement } from "@/hooks/useStockProduit.types";
import { formatNombre } from "@/utils/dashboard";
import { DataTable } from "../DataTable";
import * as styles from "./StockAdjust.styles";
import type { StockAdjustProps } from "./StockAdjust.types";

/** Quantité ajoutée par le bouton de réassort rapide. */
export const REASSORT_RAPIDE = 50;

const MOTIFS: { valeur: MotifAjustement; libelle: string }[] = [
  { valeur: "RESTOCK", libelle: "Réassort" },
  { valeur: "ADJUSTMENT", libelle: "Inventaire (correction)" },
  { valeur: "RETURN", libelle: "Retour client" },
];

/**
 * Ajustement du stock d'un produit, entrepôt par entrepôt (onglet Logistique).
 *
 * UI pure : les appels sont dans `useStockProduit`. La quantité saisie est la
 * **nouvelle valeur absolue** (contrat `UpdateInventoryRequest`) : le Stock en
 * déduit le mouvement, l'écrit dans `inventory.stock_movements` et publie un
 * `stock_changed` — c'est ce message que Spark transforme en alertes.
 */
export function StockAdjust({
  enTension,
  codesEntrepots,
  produitChoisi,
  onChoisir,
  stock,
  chargement,
  erreur,
  succes,
  envoi,
  onAjuster,
}: StockAdjustProps): React.JSX.Element {
  const [saisies, setSaisies] = useState<Record<number, string>>({});
  const [motif, setMotif] = useState<MotifAjustement>("RESTOCK");
  const [autre, setAutre] = useState("");

  const valider = (ligne: LigneStock): void => {
    const quantite = Number(saisies[ligne.warehouseId]);
    if (!Number.isInteger(quantite) || quantite < 0) return;
    onAjuster(ligne, quantite, motif);
    setSaisies((precedentes) => ({ ...precedentes, [ligne.warehouseId]: "" }));
  };

  const choisirAutre = (evenement: React.FormEvent): void => {
    evenement.preventDefault();
    const id = Number(autre);
    if (Number.isInteger(id) && id > 0) onChoisir(id);
  };

  return (
    <div css={styles.grille}>
      <div>
        <p css={styles.intitule}>Produits en tension</p>
        {enTension.length === 0 ? (
          <p css={styles.vide}>Aucun produit en rupture ni en rupture proche.</p>
        ) : (
          <ul css={styles.liste}>
            {enTension.map((produit) => (
              <li key={produit.productId}>
                <button
                  type="button"
                  css={styles.choix(produit.productId === produitChoisi)}
                  aria-pressed={produit.productId === produitChoisi}
                  onClick={() => onChoisir(produit.productId)}
                >
                  <span>{produit.libelle}</span>
                  <span css={styles.dispo}>{formatNombre(produit.disponible)} dispo</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form css={styles.autre} onSubmit={choisirAutre}>
          <Input
            label="Autre produit (id)"
            type="number"
            value={autre}
            onChange={(e) => setAutre(e.target.value)}
          />
          <Button type="submit" variant="secondary">
            Afficher
          </Button>
        </form>
      </div>

      <div>
        {!produitChoisi ? (
          <p css={styles.vide}>Choisissez un produit pour voir son stock dans chaque entrepôt.</p>
        ) : (
          <>
            <div css={styles.entete}>
              <strong>
                Produit {produitChoisi}
                {stock
                  ? ` — ${formatNombre(stock.available)} disponible(s) sur ${formatNombre(stock.quantity)}`
                  : ""}
              </strong>
              <label>
                Motif{" "}
                <select
                  css={styles.motif}
                  value={motif}
                  onChange={(e) => setMotif(e.target.value as MotifAjustement)}
                >
                  {MOTIFS.map((m) => (
                    <option key={m.valeur} value={m.valeur}>
                      {m.libelle}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {stock ? (
              <DataTable
                legende={`Stock du produit ${produitChoisi} par entrepôt`}
                vide="Ce produit n'a aucune ligne de stock."
                cle={(ligne) => String(ligne.warehouseId)}
                lignes={stock.warehouses}
                colonnes={[
                  {
                    titre: "Entrepôt",
                    cellule: (ligne) => codesEntrepots[ligne.warehouseId] ?? `#${ligne.warehouseId}`,
                  },
                  { titre: "Quantité", nombre: true, cellule: (l) => formatNombre(l.quantity) },
                  { titre: "Réservé", nombre: true, cellule: (l) => formatNombre(l.reserved) },
                  { titre: "Disponible", nombre: true, cellule: (l) => formatNombre(l.available) },
                  { titre: "Sécurité", nombre: true, cellule: (l) => formatNombre(l.safetyStock) },
                  {
                    titre: "Nouvelle quantité",
                    cellule: (ligne) => (
                      <div css={styles.actions}>
                        <input
                          aria-label={`Nouvelle quantité, entrepôt ${ligne.warehouseId}`}
                          type="number"
                          min={0}
                          css={styles.saisie}
                          value={saisies[ligne.warehouseId] ?? ""}
                          placeholder={String(ligne.quantity)}
                          onChange={(e) =>
                            setSaisies((p) => ({ ...p, [ligne.warehouseId]: e.target.value }))
                          }
                        />
                        <Button
                          variant="secondary"
                          disabled={envoi || !saisies[ligne.warehouseId]}
                          onClick={() => valider(ligne)}
                        >
                          Enregistrer
                        </Button>
                        <Button
                          variant="primary"
                          disabled={envoi}
                          onClick={() =>
                            onAjuster(ligne, ligne.quantity + REASSORT_RAPIDE, "RESTOCK")
                          }
                        >
                          +{REASSORT_RAPIDE}
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <p css={styles.vide}>{chargement ? "Lecture du stock…" : ""}</p>
            )}
          </>
        )}

        {succes ? (
          <p css={styles.message("ok")} role="status">
            {succes}
          </p>
        ) : null}
        {erreur ? (
          <p css={styles.message("erreur")} role="alert">
            {erreur.status === 403
              ? `Refusé par l'API Stock (403) : ${erreur.message}`
              : `${erreur.message} (HTTP ${erreur.status})`}
          </p>
        ) : null}
      </div>
    </div>
  );
}
