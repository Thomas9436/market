import type { ObjectId } from "mongodb";

// Forme des documents MongoDB (snake_case, tels qu'ils sont stockés), imposée
// par la validation JSON Schema de data/mongodb/init/01_catalog.js.
export type ProductStatus = "active" | "inactive";

export interface RatingDocument {
  average: number;
  count: number;
}

/**
 * Trace d'idempotence de `createProduct`. Présente tant qu'un produit a été
 * créé par l'API (les 300 produits du seed n'en ont pas).
 *  - `requestId` : clé fournie par l'appelant, unique dans la collection ;
 *  - `signature` : empreinte des données de la demande, pour refuser le même
 *    requestId avec un contenu différent ;
 *  - `pending` : true tant que le Stock n'a pas confirmé la ligne. Un document
 *    `pending` est INVISIBLE en lecture : pas de produit commandable sans stock.
 */
export interface CreationDocument {
  requestId: string;
  signature: string;
  pending: boolean;
}

export interface ProductDocument {
  _id?: ObjectId;
  product_id: number;
  sku: string;
  name: string;
  slug: string;
  brand: string;
  category: string;
  subcategory?: string;
  description?: string;
  price_cents: number;
  currency: string;
  status: ProductStatus;
  attributes: Record<string, unknown>;
  tags?: string[];
  rating?: RatingDocument;
  popularity?: number;
  created_at: Date;
  updated_at: Date;
  archived_at?: Date | null;
  creation?: CreationDocument;
}

// Clé d'idempotence : jeu de caractères volontairement étroit (elle finit dans
// les index, les logs et `ops.app_logs`).
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function isValidRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID_PATTERN.test(value);
}

// Identifiant entier positif, partagé avec PostgreSQL
// (`INTEGER NOT NULL CHECK (product_id > 0)`).
export function isValidProductId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

// Les documents renvoyés aux résolveurs n'embarquent jamais _id : il est propre
// à MongoDB et n'apparaît pas dans le contrat.
export const PROJECTION = { _id: 0 } as const;
