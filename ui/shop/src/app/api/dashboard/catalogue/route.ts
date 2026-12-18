import { NextResponse } from "next/server";
import { gatewayFetchAsUser } from "@/services/session.server";

export const dynamic = "force-dynamic";

/** Opérations GraphQL que l'onglet Catalogue est autorisé à envoyer. */
const OPERATIONS = new Set([
  "DashboardProducts",
  "DashboardProduct",
  "DashboardCategories",
  "DashboardCreateProduct",
  "DashboardUpdateProduct",
  "DashboardArchiveProduct",
]);

/**
 * Onglet Catalogue : CRUD produits par l'API GraphQL, avec le jeton de
 * l'utilisateur. Le navigateur n'envoie **pas** de requête GraphQL libre — il
 * nomme une opération de la liste ci-dessus et le serveur choisit le texte de
 * la requête. Sans cela, la page pourrait interroger n'importe quel champ du
 * schéma avec les droits de la personne connectée.
 *
 * Le contrôle de rôle reste celui du catalogue (`@requireRoles`, par requête et
 * par mutation) : un `analyst` qui forcerait `DashboardCreateProduct` reçoit un
 * `FORBIDDEN` du service, pas un refus de complaisance de cette route.
 */
const REQUETES: Record<string, string> = {
  DashboardProducts: `
    query DashboardProducts($text: String, $category: String, $limit: Int, $offset: Int) {
      searchProducts(text: $text, category: $category, limit: $limit, offset: $offset) {
        total
        items { productId sku name brand category priceCents currency status updatedAt }
      }
    }`,
  DashboardProduct: `
    query DashboardProduct($productId: Int!) {
      product(productId: $productId) {
        productId sku name slug brand category subcategory description priceCents currency
        status tags updatedAt
      }
    }`,
  DashboardCategories: `
    query DashboardCategories { categories { category total activeCount } }`,
  DashboardCreateProduct: `
    mutation DashboardCreateProduct($input: CreateProductInput!) {
      createProduct(input: $input) { productId sku name priceCents status }
    }`,
  DashboardUpdateProduct: `
    mutation DashboardUpdateProduct($productId: Int!, $input: UpdateProductInput!) {
      updateProduct(productId: $productId, input: $input) { productId name priceCents status }
    }`,
  DashboardArchiveProduct: `
    mutation DashboardArchiveProduct($productId: Int!) {
      archiveProduct(productId: $productId) { productId status archivedAt }
    }`,
};

export async function POST(request: Request): Promise<Response> {
  const corps = (await request.json().catch(() => undefined)) as
    | { operation?: unknown; variables?: Record<string, unknown> }
    | undefined;

  const operation = typeof corps?.operation === "string" ? corps.operation : "";
  if (!OPERATIONS.has(operation)) {
    return NextResponse.json({ message: "Opération GraphQL non autorisée." }, { status: 400 });
  }

  const reponse = await gatewayFetchAsUser("/graphql", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: REQUETES[operation], variables: corps?.variables ?? {} }),
  });

  const texte = await reponse.text();
  return new Response(texte, {
    status: reponse.status,
    headers: {
      "content-type": reponse.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}
