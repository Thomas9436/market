"use client";

import { useState } from "react";
import { Button, Input } from "@/design-system";
import * as styles from "./ProductForm.styles";
import type { ProductFormProps } from "./ProductForm.types";

/** Prix saisi en euros, converti en CENTIMES : la base ne connaît que des entiers. */
function enCentimes(saisie: string): number {
  const nombre = Number(saisie.replace(",", "."));
  return Number.isFinite(nombre) ? Math.round(nombre * 100) : Number.NaN;
}

/**
 * Création d'un produit (onglet Catalogue). Le formulaire est volontairement
 * court : le schéma MongoDB accepte des caractéristiques variables par
 * catégorie, mais un écran qui demanderait tout d'un coup serait inutilisable.
 * Le reste se modifie après création.
 *
 * `initialStock` déclenche la **saga du catalogue** : le produit est d'abord
 * écrit en attente (donc invisible), le Stock crée la ligne, puis le produit
 * est publié. Si le Stock refuse un entrepôt inconnu, le produit en attente est
 * supprimé — il n'y a pas de produit sans stock.
 */
export function ProductForm({ onCreer, envoi }: ProductFormProps): React.JSX.Element {
  const [sku, setSku] = useState("");
  const [nom, setNom] = useState("");
  const [marque, setMarque] = useState("");
  const [categorie, setCategorie] = useState("");
  const [prix, setPrix] = useState("");
  const [entrepot, setEntrepot] = useState("1");
  const [quantite, setQuantite] = useState("10");
  const [probleme, setProbleme] = useState<string | undefined>();

  const soumettre = async (evenement: React.FormEvent): Promise<void> => {
    evenement.preventDefault();
    const centimes = enCentimes(prix);
    if (!sku.trim() || !nom.trim() || !marque.trim() || !categorie.trim()) {
      setProbleme("SKU, nom, marque et catégorie sont obligatoires.");
      return;
    }
    if (!Number.isFinite(centimes) || centimes <= 0) {
      setProbleme("Le prix doit être un montant positif (ex. 19,95).");
      return;
    }
    setProbleme(undefined);
    await onCreer({
      sku: sku.trim().toUpperCase(),
      name: nom.trim(),
      brand: marque.trim(),
      category: categorie.trim(),
      priceCents: centimes,
      initialStock: {
        warehouseId: Number(entrepot),
        quantity: Number(quantite),
        safetyStock: Math.max(1, Math.round(Number(quantite) * 0.1)),
      },
    });
    setSku("");
    setNom("");
    setPrix("");
  };

  return (
    <form css={styles.formulaire} onSubmit={soumettre} noValidate>
      <Input label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} required />
      <Input label="Nom" value={nom} onChange={(e) => setNom(e.target.value)} required />
      <Input label="Marque" value={marque} onChange={(e) => setMarque(e.target.value)} required />
      <Input
        label="Catégorie"
        value={categorie}
        onChange={(e) => setCategorie(e.target.value)}
        required
      />
      <Input
        label="Prix (€)"
        value={prix}
        onChange={(e) => setPrix(e.target.value)}
        hint="Converti en centimes à l'envoi"
        required
      />
      <Input
        label="Entrepôt"
        type="number"
        value={entrepot}
        onChange={(e) => setEntrepot(e.target.value)}
      />
      <Input
        label="Stock initial"
        type="number"
        value={quantite}
        onChange={(e) => setQuantite(e.target.value)}
      />

      {probleme ? (
        <p css={styles.note} role="alert">
          {probleme}
        </p>
      ) : null}

      <div css={styles.pleineLargeur}>
        <Button type="submit" variant="primary" loading={envoi}>
          Créer le produit
        </Button>
      </div>

      <p css={styles.note}>
        La création est <strong>idempotente</strong> : une clé est fabriquée à chaque envoi du
        formulaire, et rejouer le même appel ne crée jamais un second produit. Le produit est
        publié seulement après que le Stock a créé sa ligne.
      </p>
    </form>
  );
}
