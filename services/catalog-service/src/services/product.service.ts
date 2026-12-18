// Règles métier du catalogue. Ne connaît ni HTTP ni GraphQL : les résolveurs
// l'appellent, elle appelle les repositories et le client Stock.
import { logger } from "../config/logger.js";
import { toProductDto, slugify, type ProductDto } from "../dto/product.dto.js";
import {
  isValidProductId,
  isValidRequestId,
  type ProductDocument,
  type ProductStatus,
} from "../entities/product.entity.js";
import {
  AlreadyExistsError,
  BadRequestError,
  InvalidStateError,
  NotFoundError,
  RequestIdReusedError,
} from "../exceptions/errors.js";
import { createStockLine, deleteStockLines, type InitialStock } from "../clients/stockClient.js";
import * as repo from "../repositories/product.repository.js";

export const MAX_PAGE_SIZE = 100;

export interface CreateProductInput {
  requestId: string;
  productId?: number | null;
  sku: string;
  name: string;
  brand: string;
  category: string;
  subcategory?: string | null;
  description?: string | null;
  priceCents: number;
  attributes?: Record<string, unknown> | null;
  tags?: string[] | null;
  initialStock?: InitialStock | null;
}

export interface UpdateProductInput {
  name?: string | null;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  description?: string | null;
  priceCents?: number | null;
  status?: ProductStatus | null;
  attributes?: Record<string, unknown> | null;
  tags?: string[] | null;
}

export async function getProduct(productId: number): Promise<ProductDto | null> {
  assertProductId(productId);
  const doc = await repo.findByProductId(productId);
  return doc ? toProductDto(doc) : null;
}

// Lecture par lot : utilisée par la saga de orders-service pour valoriser une
// commande en UN appel. Les identifiants inconnus sont simplement absents.
export async function getProducts(ids: readonly number[]): Promise<ProductDto[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  if (unique.length > MAX_PAGE_SIZE) {
    throw new BadRequestError(
      `Trop d'identifiants demandés (${unique.length}) : ${MAX_PAGE_SIZE} au maximum par appel.`,
    );
  }
  unique.forEach(assertProductId);
  const docs = await repo.findByProductIds(unique);
  return docs.map(toProductDto);
}

export async function searchProducts(criteria: {
  text?: string | null;
  category?: string | null;
  status?: ProductStatus | null;
  limit?: number | null;
  offset?: number | null;
}): Promise<{ items: ProductDto[]; total: number; limit: number; offset: number }> {
  const limit = clamp(criteria.limit ?? 20, 1, MAX_PAGE_SIZE);
  const offset = Math.max(0, criteria.offset ?? 0);
  const { items, total } = await repo.search({
    text: criteria.text ?? null,
    category: criteria.category ?? null,
    status: criteria.status ?? null,
    limit,
    offset,
  });
  return { items: items.map(toProductDto), total, limit, offset };
}

export async function categories(): Promise<
  { category: string; total: number; activeCount: number }[]
> {
  return repo.countByCategory();
}

/**
 * Empreinte des données de la demande. Sert à refuser le même `requestId`
 * réutilisé avec un contenu différent : sans elle, une faute de frappe dans le
 * second appel passerait inaperçue et renverrait le premier produit.
 * Sérialisation à clés triées : l'ordre des champs ne doit pas changer
 * l'empreinte.
 */
function creationSignature(input: CreateProductInput): string {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, stable(v)]),
      );
    }
    return value;
  };
  const { requestId: _ignored, ...business } = input;
  return JSON.stringify(stable(business));
}

/**
 * Crée un produit de façon IDEMPOTENTE, en deux temps :
 *
 *  1. le document est inséré avec `creation.pending = true` — il est déjà
 *     unique (requestId, product_id, sku, slug) mais INVISIBLE en lecture ;
 *  2. le Stock crée la ligne correspondante, puis le produit est publié.
 *
 * Rejouer l'appel avec le même `requestId` ne crée jamais un second produit :
 *  - création déjà publiée  → le produit est renvoyé tel quel ;
 *  - création en attente    → la saga REPREND où elle s'était arrêtée ;
 *  - mêmes clés, données différentes → refus (`REQUEST_ID_REUSED`).
 *
 * C'est préférable à une compensation par suppression : une panne passagère du
 * Stock ne détruit plus le travail déjà fait, et aucun produit sans stock n'est
 * jamais visible. Seul un refus DÉFINITIF du Stock (entrepôt inconnu) libère
 * l'identifiant et le SKU, puisque rejouer n'y changerait rien.
 */
export async function createProduct(input: CreateProductInput): Promise<ProductDto> {
  if (!isValidRequestId(input.requestId)) {
    throw new BadRequestError(
      "requestId invalide : 1 à 128 caractères parmi A-Z a-z 0-9 _ - (clé d'idempotence).",
      { requestId: input.requestId },
    );
  }
  if (input.priceCents < 0 || !Number.isInteger(input.priceCents)) {
    throw new BadRequestError("priceCents doit être un entier positif (montant en centimes).");
  }
  const signature = creationSignature(input);

  const seen = await repo.findByRequestId(input.requestId);
  if (seen) return resume(seen, input, signature);

  if (input.productId !== undefined && input.productId !== null) {
    assertProductId(input.productId);
  }
  const productId = input.productId ?? (await repo.nextProductId());
  assertProductId(productId);

  if (await repo.findAnyByProductId(productId)) {
    throw new AlreadyExistsError("product_id", productId);
  }
  if (await repo.findBySku(input.sku)) {
    throw new AlreadyExistsError("SKU", input.sku);
  }
  const slug = await uniqueSlug(input.name);

  const now = new Date();
  const doc: ProductDocument = {
    product_id: productId,
    sku: input.sku,
    name: input.name,
    slug,
    brand: input.brand,
    category: input.category,
    ...(input.subcategory ? { subcategory: input.subcategory } : {}),
    ...(input.description ? { description: input.description } : {}),
    price_cents: input.priceCents,
    currency: "EUR",
    status: "active",
    attributes: input.attributes ?? {},
    tags: input.tags ?? [],
    popularity: 0,
    created_at: now,
    updated_at: now,
    archived_at: null,
    creation: { requestId: input.requestId, signature, pending: true },
  };

  try {
    await repo.insert(doc);
  } catch (err) {
    // Deux appels simultanés avec le même requestId : l'index unique partiel en
    // laisse passer UN seul. Le perdant reprend le document du gagnant au lieu
    // de renvoyer une erreur technique.
    if (!isDuplicateKey(err)) throw err;
    const concurrent = await repo.findByRequestId(input.requestId);
    if (!concurrent) throw err;
    return resume(concurrent, input, signature);
  }

  return confirmStockThenPublish(doc, input);
}

function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: number }).code === 11000;
}

/** Reprise d'un `createProduct` déjà vu, identifié par son `requestId`. */
async function resume(
  existing: ProductDocument,
  input: CreateProductInput,
  signature: string,
): Promise<ProductDto> {
  if (existing.creation?.signature !== signature) {
    throw new RequestIdReusedError(input.requestId);
  }
  if (!existing.creation.pending) {
    logger().info(
      { productId: existing.product_id, requestId: input.requestId },
      "createProduct rejoué : produit déjà créé, rien à refaire (idempotence)",
    );
    return toProductDto(existing);
  }
  logger().warn(
    { productId: existing.product_id, requestId: input.requestId },
    "createProduct rejoué : création en attente, reprise de la saga",
  );
  return confirmStockThenPublish(existing, input);
}

/** Étape 2 de la saga : le Stock confirme, puis le produit devient visible. */
async function confirmStockThenPublish(
  doc: ProductDocument,
  input: CreateProductInput,
): Promise<ProductDto> {
  const productId = doc.product_id;
  if (input.initialStock) {
    try {
      await createStockLine(productId, input.initialStock);
    } catch (err) {
      // Refus DÉFINITIF (entrepôt inconnu) : rejouer ne changerait rien, on
      // libère l'identifiant et le SKU. Toute autre panne laisse le produit en
      // attente : un rejeu avec le même requestId reprendra ici même.
      if (err instanceof BadRequestError) {
        await repo.remove(productId);
        logger().error(
          { productId, requestId: input.requestId, err: err.message },
          "Stock refusé définitivement : produit en attente supprimé (compensation)",
        );
      } else {
        logger().error(
          { productId, requestId: input.requestId, err: (err as Error).message },
          "Stock non confirmé : produit laissé en attente, rejouable avec le même requestId",
        );
      }
      throw err;
    }
  }
  const published = await repo.publish(productId);
  if (!published) throw new InvalidStateError(`Publication impossible : ${productId} a disparu.`);
  logger().info({ productId, requestId: input.requestId }, "Produit créé et publié");
  return toProductDto(published);
}

export async function updateProduct(
  productId: number,
  input: UpdateProductInput,
): Promise<ProductDto> {
  assertProductId(productId);
  const existing = await repo.findByProductId(productId);
  if (!existing) throw new NotFoundError(productId);

  if (input.priceCents !== undefined && input.priceCents !== null) {
    if (input.priceCents < 0 || !Number.isInteger(input.priceCents)) {
      throw new BadRequestError("priceCents doit être un entier positif (montant en centimes).");
    }
  }

  const changes: Partial<ProductDocument> = {};
  if (input.name) {
    changes.name = input.name;
    if (input.name !== existing.name) changes.slug = await uniqueSlug(input.name, productId);
  }
  if (input.brand) changes.brand = input.brand;
  if (input.category) changes.category = input.category;
  if (input.subcategory !== undefined && input.subcategory !== null) {
    changes.subcategory = input.subcategory;
  }
  if (input.description !== undefined && input.description !== null) {
    changes.description = input.description;
  }
  if (input.priceCents !== undefined && input.priceCents !== null) {
    changes.price_cents = input.priceCents;
  }
  if (input.attributes) changes.attributes = input.attributes;
  if (input.tags) changes.tags = input.tags;
  if (input.status) {
    changes.status = input.status;
    changes.archived_at = input.status === "inactive" ? new Date() : null;
  }
  if (Object.keys(changes).length === 0) {
    throw new BadRequestError("Aucun champ à modifier.");
  }

  const updated = await repo.update(productId, changes);
  if (!updated) throw new NotFoundError(productId);
  return toProductDto(updated);
}

// Archiver = la bonne façon de retirer un produit : l'historique des commandes
// garde un product_id valide (lien logique avec PostgreSQL).
export async function archiveProduct(productId: number): Promise<ProductDto> {
  assertProductId(productId);
  const existing = await repo.findByProductId(productId);
  if (!existing) throw new NotFoundError(productId);
  if (existing.status === "inactive") {
    throw new InvalidStateError(`${productId} est déjà archivé.`, { productId });
  }
  const updated = await repo.update(productId, { status: "inactive", archived_at: new Date() });
  if (!updated) throw new NotFoundError(productId);
  return toProductDto(updated);
}

export async function deleteProduct(
  productId: number,
): Promise<{ productId: number; deleted: boolean; stockLinesRemoved: boolean }> {
  assertProductId(productId);
  const existing = await repo.findByProductId(productId);
  if (!existing) throw new NotFoundError(productId);

  // Le Stock refuse (409) si le produit a un historique ou des réservations :
  // deleteStockLines lève alors ProductHasHistoryError et rien n'est supprimé.
  const stockLinesRemoved = await deleteStockLines(productId);
  const deleted = await repo.remove(productId);
  logger().info({ productId, stockLinesRemoved }, "Produit supprimé définitivement");
  return { productId, deleted, stockLinesRemoved };
}

function assertProductId(productId: number): void {
  if (!isValidProductId(productId)) {
    throw new BadRequestError(
      `productId « ${productId} » invalide : entier positif attendu (identifiant partagé avec PostgreSQL).`,
      { productId },
    );
  }
}

async function uniqueSlug(name: string, ignoreProductId?: number): Promise<string> {
  const base = slugify(name) || "produit";
  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const found = await repo.findBySlug(candidate);
    if (!found || found.product_id === ignoreProductId) return candidate;
  }
  throw new InvalidStateError(`Impossible de produire un slug unique pour « ${name} ».`);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
