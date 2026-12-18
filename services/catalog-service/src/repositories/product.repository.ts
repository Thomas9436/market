// Accès MongoDB — SEULE couche qui connaît la base du catalogue.
import type { Filter, Sort } from "mongodb";
import { counters, products } from "../config/mongo.js";
import { PROJECTION, type ProductDocument, type ProductStatus } from "../entities/product.entity.js";

export interface SearchCriteria {
  text?: string | null;
  category?: string | null;
  status?: ProductStatus | null;
  limit: number;
  offset: number;
}

/**
 * Un produit dont la création n'est pas confirmée (stock non créé) est
 * INVISIBLE : toutes les lectures métier portent ce filtre. `$ne: true` couvre
 * aussi les 300 produits du seed, qui n'ont pas de sous-document `creation`.
 */
export const PUBLISHED: Filter<ProductDocument> = { "creation.pending": { $ne: true } };

export async function findByProductId(productId: number): Promise<ProductDocument | null> {
  return products().findOne({ product_id: productId, ...PUBLISHED }, { projection: PROJECTION });
}

/**
 * Lecture SANS le filtre `PUBLISHED` : réservée à la création, qui doit voir un
 * produit en attente pour ne pas réattribuer son identifiant.
 */
export async function findAnyByProductId(productId: number): Promise<ProductDocument | null> {
  return products().findOne({ product_id: productId }, { projection: PROJECTION });
}

export async function findByRequestId(requestId: string): Promise<ProductDocument | null> {
  return products().findOne({ "creation.requestId": requestId }, { projection: PROJECTION });
}

export async function findByProductIds(ids: readonly number[]): Promise<ProductDocument[]> {
  if (ids.length === 0) return [];
  return products()
    .find({ product_id: { $in: [...ids] }, ...PUBLISHED }, { projection: PROJECTION })
    .toArray();
}

export async function findBySku(sku: string): Promise<ProductDocument | null> {
  return products().findOne({ sku }, { projection: PROJECTION });
}

export async function findBySlug(slug: string): Promise<ProductDocument | null> {
  return products().findOne({ slug }, { projection: PROJECTION });
}

function toFilter(criteria: SearchCriteria): Filter<ProductDocument> {
  const filter: Filter<ProductDocument> = { ...PUBLISHED };
  // $text s'appuie sur l'index texte (nom, marque, description) créé à l'init.
  if (criteria.text) filter.$text = { $search: criteria.text };
  if (criteria.category) filter.category = criteria.category;
  if (criteria.status) filter.status = criteria.status;
  return filter;
}

export async function search(
  criteria: SearchCriteria,
): Promise<{ items: ProductDocument[]; total: number }> {
  const filter = toFilter(criteria);
  // Recherche texte : on trie par pertinence ; sinon par popularité décroissante
  // (l'index idx_status_popularity sert ce tri sans étape de tri en mémoire).
  const sort: Sort = criteria.text
    ? { score: { $meta: "textScore" }, product_id: 1 }
    : { popularity: -1, product_id: 1 };
  const projection = criteria.text
    ? { ...PROJECTION, score: { $meta: "textScore" } }
    : PROJECTION;

  const [items, total] = await Promise.all([
    products()
      .find(filter, { projection })
      .sort(sort)
      .skip(criteria.offset)
      .limit(criteria.limit)
      .toArray(),
    products().countDocuments(filter),
  ]);
  return { items, total };
}

export async function countByCategory(): Promise<
  { category: string; total: number; activeCount: number }[]
> {
  return products()
    .aggregate<{ category: string; total: number; activeCount: number }>([
      { $match: PUBLISHED },
      {
        $group: {
          _id: "$category",
          total: { $sum: 1 },
          activeCount: { $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] } },
        },
      },
      { $project: { _id: 0, category: "$_id", total: 1, activeCount: 1 } },
      { $sort: { category: 1 } },
    ])
    .toArray();
}

export async function insert(doc: ProductDocument): Promise<void> {
  await products().insertOne(doc);
}

export async function update(
  productId: number,
  changes: Partial<ProductDocument>,
): Promise<ProductDocument | null> {
  return products().findOneAndUpdate(
    { product_id: productId, ...PUBLISHED },
    { $set: { ...changes, updated_at: new Date() } },
    { returnDocument: "after", projection: PROJECTION },
  );
}

/**
 * Dernière étape de la saga « createProduct » : le Stock a confirmé, le produit
 * devient visible. Volontairement séparée d'`update()`, qui ne voit que le
 * publié et ne pourrait donc pas atteindre un document en attente.
 */
export async function publish(productId: number): Promise<ProductDocument | null> {
  return products().findOneAndUpdate(
    { product_id: productId },
    { $set: { "creation.pending": false, updated_at: new Date() } },
    { returnDocument: "after", projection: PROJECTION },
  );
}

export async function remove(productId: number): Promise<boolean> {
  const res = await products().deleteOne({ product_id: productId });
  return res.deletedCount === 1;
}

// product_id tient dans un INTEGER PostgreSQL : au-delà, mieux vaut refuser que
// d'écrire une valeur que l'autre base rejettera.
const MAX_PRODUCT_ID = 2_147_483_647;
const COUNTER_ID = "product_id";

/**
 * Prochain identifiant, par incrément ATOMIQUE du compteur `catalog.counters`.
 * Le catalogue est la source unique des product_id (lien logique avec
 * PostgreSQL), donc il les attribue lui-même. Un `max(product_id) + 1` serait
 * sujet aux courses : deux créations simultanées tireraient le même numéro.
 */
export async function nextProductId(): Promise<number> {
  const counter = await counters().findOneAndUpdate(
    { _id: COUNTER_ID, value: { $lt: MAX_PRODUCT_ID } },
    { $inc: { value: 1 } },
    { returnDocument: "after", upsert: false },
  );
  if (!counter) throw new Error("Compteur product_id absent ou épuisé (catalog.counters).");
  return counter.value;
}

/**
 * Aligne le compteur sur le plus grand product_id existant, sans jamais le faire
 * reculer ($max). Indispensable parce que le seed écrit les 300 produits
 * DIRECTEMENT dans MongoDB, sans passer par le service.
 */
export async function syncProductIdCounter(): Promise<number> {
  const [highest] = await products()
    .find({}, { projection: { _id: 0, product_id: 1 } })
    .sort({ product_id: -1 })
    .limit(1)
    .toArray();
  const value = highest ? highest.product_id : 0;
  await counters().updateOne({ _id: COUNTER_ID }, { $max: { value } }, { upsert: true });
  const current = await counters().findOne({ _id: COUNTER_ID });
  return current?.value ?? value;
}
