/**
 * Règles partagées entre le navigateur et le BFF sur une commande.
 *
 * Elles sont ici, et non dans `services/orders.service.ts`, parce que ce
 * fichier-là est **serveur uniquement** (il détient le secret du compte
 * technique) : un composant client ne peut pas l'importer. Dupliquer la
 * constante serait le meilleur moyen de la voir diverger.
 */

/** Référence client telle que la produit le générateur : `CUS-0000001`. */
export const CUSTOMER_REF_PATTERN = /^CUS-\d{7}$/;

/** Référence de commande produite par PostgreSQL : `ORD-00010001`. */
export const ORDER_REF_PATTERN = /^ORD-\d{8}$/;
