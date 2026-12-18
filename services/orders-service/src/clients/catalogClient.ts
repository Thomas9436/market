import { readFileSync } from "node:fs";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ProductUnavailableError } from "../exceptions/errors.js";
import { ServiceClient } from "./httpClient.js";
import { serviceToken } from "./authClient.js";

export interface CatalogProduct {
  productId: number;
  name: string;
  priceCents: number;
  status: "active" | "inactive";
}

// Deux implémentations derrière la même interface : `stub` lit le catalogue
// généré (le service GraphQL n'existe pas encore), `graphql` interrogera
// catalog-service. Le choix se fait par CATALOG_MODE, sans toucher à la saga.
export interface CatalogClient {
  readonly mode: "stub" | "graphql";
  findProducts(productIds: readonly number[]): Promise<Map<number, CatalogProduct>>;
}

interface SeedProduct {
  product_id: number;
  name: string;
  price_cents: number;
  status: string;
}

class StubCatalogClient implements CatalogClient {
  readonly mode = "stub" as const;
  private products: Map<number, CatalogProduct> | undefined;

  private load(): Map<number, CatalogProduct> {
    if (this.products) return this.products;
    const file = env().CATALOG_SEED_FILE;
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch (err) {
      // Donnée générée : elle n'existe qu'après le seeder. Message actionnable
      // plutôt qu'un ENOENT au premier appel de commande.
      throw new Error(
        `Catalogue introuvable (${file}). En mode stub, lancez « python market.py seed » ` +
          `puis vérifiez que data/seed est monté dans le conteneur. Cause : ${(err as Error).message}`,
      );
    }
    const raw = JSON.parse(content) as SeedProduct[];
    this.products = new Map(
      raw.map((p) => [
        p.product_id,
        {
          productId: p.product_id,
          name: p.name,
          priceCents: p.price_cents,
          status: p.status === "active" ? ("active" as const) : ("inactive" as const),
        },
      ]),
    );
    logger().info({ file, products: this.products.size }, "Catalogue chargé (mode stub)");
    return this.products;
  }

  async findProducts(productIds: readonly number[]): Promise<Map<number, CatalogProduct>> {
    const all = this.load();
    const found = new Map<number, CatalogProduct>();
    for (const id of productIds) {
      const product = all.get(id);
      if (product) found.set(id, product);
    }
    return found;
  }
}

class GraphqlCatalogClient implements CatalogClient {
  readonly mode = "graphql" as const;
  private readonly client = new ServiceClient("catalog-service", env().CATALOG_SERVICE_URL);

  async findProducts(productIds: readonly number[]): Promise<Map<number, CatalogProduct>> {
    const token = await serviceToken();
    const res = await this.client.call<{
      data?: { products?: { productId: number; name: string; priceCents: number; status: string }[] };
    }>({
      method: "POST",
      path: "/graphql",
      idempotent: true,
      headers: { authorization: `Bearer ${token}` },
      body: {
        query: `query Products($ids: [Int!]!) {
          products(ids: $ids) { productId name priceCents status }
        }`,
        variables: { ids: [...productIds] },
      },
    });
    const list = res.body?.data?.products ?? [];
    return new Map(
      list.map((p) => [
        p.productId,
        {
          productId: p.productId,
          name: p.name,
          priceCents: p.priceCents,
          status: p.status === "active" ? ("active" as const) : ("inactive" as const),
        },
      ]),
    );
  }
}

let instance: CatalogClient | undefined;

export function catalogClient(): CatalogClient {
  instance ??= env().CATALOG_MODE === "graphql" ? new GraphqlCatalogClient() : new StubCatalogClient();
  return instance;
}

export function resetCatalogClient(): void {
  instance = undefined;
}

// Le client n'envoie jamais de prix : ils viennent d'ici, et un produit inconnu
// ou archivé arrête la commande avant toute écriture.
export async function priceItems(
  items: readonly { productId: number; quantity: number }[],
): Promise<Map<number, CatalogProduct>> {
  const ids = [...new Set(items.map((i) => i.productId))];
  const found = await catalogClient().findProducts(ids);

  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw new ProductUnavailableError(`Produit inconnu du catalogue : ${missing.join(", ")}.`, {
      unknownProducts: missing,
    });
  }
  const archived = ids.filter((id) => found.get(id)!.status !== "active");
  if (archived.length > 0) {
    throw new ProductUnavailableError(
      `${archived.join(", ")} est archivé : il ne peut plus être commandé.`,
      { archivedProducts: archived },
    );
  }
  return found;
}
