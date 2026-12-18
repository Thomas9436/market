import { GraphQLError, GraphQLScalarType, Kind } from "graphql";
import { env } from "../config/env.js";
import { pingMongo } from "../config/mongo.js";
import type { GraphQLContext } from "../security/requireRoles.js";
import * as service from "../services/product.service.js";
import type { CreateProductInput, UpdateProductInput } from "../services/product.service.js";

// Les dates circulent en ISO 8601 avec fuseau (convention du projet).
export const DateTimeScalar = new GraphQLScalarType<string, string>({
  name: "DateTime",
  description: "Date ISO 8601 avec fuseau.",
  serialize(value) {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "string") return value;
    throw new GraphQLError("DateTime attend une date ou une chaîne ISO 8601.");
  },
  parseValue(value) {
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
      throw new GraphQLError("DateTime invalide : attendu une chaîne ISO 8601.");
    }
    return value;
  },
  parseLiteral(node) {
    if (node.kind !== Kind.STRING || Number.isNaN(Date.parse(node.value))) {
      throw new GraphQLError("DateTime invalide : attendu une chaîne ISO 8601.");
    }
    return node.value;
  },
});

// Caractéristiques libres : objet JSON quelconque (c'est tout l'intérêt de
// MongoDB pour le catalogue). On refuse seulement ce qui n'est pas un objet.
export const ProductAttributesScalar = new GraphQLScalarType<
  Record<string, unknown>,
  Record<string, unknown>
>({
  name: "ProductAttributes",
  description: "Caractéristiques libres du produit (objet JSON).",
  serialize(value) {
    return (value ?? {}) as Record<string, unknown>;
  },
  parseValue(value) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new GraphQLError("attributes attend un objet JSON.");
    }
    return value as Record<string, unknown>;
  },
  parseLiteral(node, variables) {
    return parseLiteralObject(node, variables);
  },
});

function parseLiteralObject(node: unknown, variables: Record<string, unknown> | null | undefined): any {
  const ast = node as { kind: string; [key: string]: any };
  switch (ast.kind) {
    case Kind.OBJECT:
      return Object.fromEntries(
        ast.fields.map((f: any) => [f.name.value, parseLiteralObject(f.value, variables)]),
      );
    case Kind.LIST:
      return ast.values.map((v: any) => parseLiteralObject(v, variables));
    case Kind.STRING:
    case Kind.ENUM:
      return ast.value;
    case Kind.INT:
      return Number.parseInt(ast.value, 10);
    case Kind.FLOAT:
      return Number.parseFloat(ast.value);
    case Kind.BOOLEAN:
      return ast.value;
    case Kind.NULL:
      return null;
    case Kind.VARIABLE:
      return variables?.[ast.name.value] ?? null;
    default:
      throw new GraphQLError(`Valeur non prise en charge pour attributes (${ast.kind}).`);
  }
}

const startedAt = Date.now();

// Les résolveurs ne contiennent AUCUNE règle métier : ils lisent les arguments
// et délèguent à services/product.service.ts (même découpage que les
// controllers des services REST).
export const resolvers = {
  DateTime: DateTimeScalar,
  ProductAttributes: ProductAttributesScalar,

  Query: {
    product: (_p: unknown, args: { productId: number }) => service.getProduct(args.productId),

    products: (_p: unknown, args: { ids: number[] }) => service.getProducts(args.ids),

    searchProducts: (
      _p: unknown,
      args: {
        text?: string | null;
        category?: string | null;
        status?: "active" | "inactive" | null;
        limit?: number | null;
        offset?: number | null;
      },
    ) => service.searchProducts(args),

    categories: () => service.categories(),

    health: async () => {
      const e = env();
      let mongodb = "up";
      try {
        await pingMongo();
      } catch {
        mongodb = "down";
      }
      return {
        status: mongodb === "up" ? "ok" : "degraded",
        service: e.SERVICE_NAME,
        version: e.SERVICE_VERSION,
        mongodb,
        uptimeS: Math.floor((Date.now() - startedAt) / 1000),
      };
    },
  },

  Mutation: {
    createProduct: (_p: unknown, args: { input: CreateProductInput }, ctx: GraphQLContext) =>
      service.createProduct(args.input).then(logged(ctx, "catalog.product_created")),

    updateProduct: (
      _p: unknown,
      args: { productId: number; input: UpdateProductInput },
      ctx: GraphQLContext,
    ) => service.updateProduct(args.productId, args.input).then(logged(ctx, "catalog.product_updated")),

    archiveProduct: (_p: unknown, args: { productId: number }, ctx: GraphQLContext) =>
      service.archiveProduct(args.productId).then(logged(ctx, "catalog.product_archived")),

    deleteProduct: (_p: unknown, args: { productId: number }, ctx: GraphQLContext) =>
      service.deleteProduct(args.productId),
  },
};

// Les écritures sont journalisées avec l'auteur (sub), jamais avec son email.
function logged<T extends { productId: number }>(ctx: GraphQLContext, event: string) {
  return async (result: T): Promise<T> => {
    const { writeAppLog } = await import("../repositories/appLog.repository.js");
    await writeAppLog({
      level: "INFO",
      event,
      message: `${event} ${result.productId}`,
      traceId: ctx.traceId,
      ...(ctx.auth ? { userSub: ctx.auth.sub, userRoles: ctx.auth.roles } : {}),
      attributes: { productId: result.productId },
    });
    return result;
  };
}
