import type { PoolClient } from "pg";
import { query } from "../config/db.js";
import type { OrderDto, OrderItemDto, OrderSummaryDto } from "../dto/order.dto.js";
import type {
  OrderItemRow,
  OrderRow,
  OrderStatus,
  RecentOrderRow,
  StatusHistoryRow,
} from "../entities/order.entity.js";

const orderColumns = (alias = ""): string => {
  const p = alias ? `${alias}.` : "";
  return `${p}order_id, ${p}order_ref, ${p}customer_id, ${p}status, ${p}channel, ${p}item_count,
          ${p}total_cents, ${p}currency, ${p}shipping_city, ${p}shipping_region, ${p}failure_reason,
          ${p}created_at, ${p}updated_at, ${p}created_at::text AS created_at_key`;
};

const ORDER_COLUMNS = orderColumns();

// Identifie une ligne de orders.orders. `createdAtKey` est la représentation
// TEXTE de created_at : la repasser telle quelle à PostgreSQL garantit l'égalité
// exacte, ce qu'une Date JavaScript (millisecondes) ne permet pas.
export interface OrderKey {
  orderId: string;
  createdAtKey: string;
}

export function orderKeyOf(row: OrderRow): OrderKey {
  return { orderId: row.order_id, createdAtKey: row.created_at_key };
}

export function toOrderItemDto(row: OrderItemRow): OrderItemDto {
  return {
    lineNo: row.line_no,
    productId: row.product_id,
    productNameSnapshot: row.product_name_snapshot,
    warehouseId: row.warehouse_id,
    quantity: row.quantity,
    unitPriceCents: row.unit_price_cents,
    lineTotalCents: row.line_total_cents,
  };
}

export function toOrderDto(
  row: OrderRow,
  customerRef: string,
  items: OrderItemRow[],
  paymentId: string | null,
): OrderDto {
  return {
    orderId: Number(row.order_id),
    orderRef: row.order_ref,
    customerRef,
    status: row.status,
    channel: row.channel,
    itemCount: row.item_count,
    totalCents: row.total_cents,
    currency: "EUR",
    shippingCity: row.shipping_city,
    shippingRegion: row.shipping_region,
    failureReason: row.failure_reason,
    paymentId,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    items: items.map(toOrderItemDto),
  };
}

export function toSummaryDto(row: RecentOrderRow): OrderSummaryDto {
  return {
    orderId: Number(row.order_id),
    orderRef: row.order_ref,
    customerRef: row.customer_ref,
    customerDisplay: row.customer_display,
    status: row.status,
    channel: row.channel,
    itemCount: row.item_count,
    totalCents: row.total_cents,
    shippingRegion: row.shipping_region,
    createdAt: row.created_at.toISOString(),
  };
}

export async function findCustomer(
  customerRef: string,
): Promise<{ customerId: string; region: string | null } | undefined> {
  const rows = await query<{ customer_id: string; region: string | null }>(
    `SELECT customer_id, region FROM orders.customers WHERE customer_ref = $1`,
    [customerRef],
  );
  const row = rows[0];
  return row ? { customerId: row.customer_id, region: row.region } : undefined;
}

/**
 * Référence d'un client à partir de son courriel, SANS le créer.
 *
 * Sert au filtre `customerEmail` de la liste : lire des commandes ne doit
 * jamais créer une fiche client. `undefined` si personne n'a ce courriel.
 */
export async function findCustomerRefByEmail(email: string): Promise<string | undefined> {
  const rows = await query<{ customer_ref: string }>(
    `SELECT customer_ref FROM orders.customers WHERE email = $1`,
    [email],
  );
  return rows[0]?.customer_ref;
}

/**
 * Retrouve le client par son courriel, ou le crée au premier achat.
 *
 * Pourquoi ici et pas dans `auth` : `orders.customers` est la **seule** source
 * d'identité d'un client, et `orders-service` est le seul service qui a le
 * droit d'y écrire. Le courriel suffit à faire le lien (colonne `CITEXT UNIQUE`)
 * — aucun service ne lit le schéma d'un autre.
 *
 * `customer_ref` n'a pas de valeur par défaut en base (format imposé par un
 * `CHECK`) : on la calcule à partir du plus grand identifiant connu. Deux
 * achats simultanés d'un client nouveau peuvent viser la même référence ; la
 * contrainte d'unicité tranche et on réessaie.
 */
export async function findOrCreateCustomerByEmail(
  email: string,
  fullName: string | undefined,
): Promise<{ customerId: string; region: string | null; customerRef: string }> {
  for (let essai = 0; essai < 3; essai += 1) {
    const existant = await query<{ customer_id: string; region: string | null; customer_ref: string }>(
      `SELECT customer_id, region, customer_ref FROM orders.customers WHERE email = $1`,
      [email],
    );
    const trouve = existant[0];
    if (trouve) {
      return {
        customerId: trouve.customer_id,
        region: trouve.region,
        customerRef: trouve.customer_ref,
      };
    }

    // Le nom est découpé au premier espace : les deux colonnes sont NOT NULL.
    const nom = (fullName ?? "").trim();
    const espace = nom.indexOf(" ");
    const prenom = (espace > 0 ? nom.slice(0, espace) : nom) || "Client";
    const famille = (espace > 0 ? nom.slice(espace + 1) : "") || "Market";

    const cree = await query<{ customer_id: string; region: string | null; customer_ref: string }>(
      `INSERT INTO orders.customers (customer_ref, email, first_name, last_name)
       SELECT 'CUS-' || lpad(((SELECT coalesce(max(customer_id), 0) FROM orders.customers) + 1)::text, 7, '0'),
              $1, $2, $3
       ON CONFLICT DO NOTHING
       RETURNING customer_id, region, customer_ref`,
      [email, prenom.slice(0, 60), famille.slice(0, 60)],
    );
    const nouveau = cree[0];
    if (nouveau) {
      return {
        customerId: nouveau.customer_id,
        region: nouveau.region,
        customerRef: nouveau.customer_ref,
      };
    }
    // Conflit (courriel OU référence déjà pris entre-temps) : on relit.
  }
  throw new Error(`Impossible de retrouver ou créer le client ${email}.`);
}

export async function insertOrder(
  client: PoolClient,
  order: {
    customerId: string;
    channel: string;
    itemCount: number;
    totalCents: number;
    shippingCity: string | null;
    shippingRegion: string | null;
  },
): Promise<OrderRow> {
  const res = await client.query<OrderRow>(
    `INSERT INTO orders.orders (customer_id, channel, item_count, total_cents, shipping_city, shipping_region)
          VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING ${ORDER_COLUMNS}`,
    [
      order.customerId,
      order.channel,
      order.itemCount,
      order.totalCents,
      order.shippingCity,
      order.shippingRegion,
    ],
  );
  return res.rows[0]!;
}

export async function insertItems(
  client: PoolClient,
  order: OrderKey,
  items: readonly {
    productId: number;
    productName: string;
    quantity: number;
    unitPriceCents: number;
  }[],
): Promise<void> {
  // Une seule requête pour toutes les lignes : unnest évite N allers-retours.
  await client.query(
    `INSERT INTO orders.order_items
       (order_id, order_created_at, line_no, product_id, product_name_snapshot, quantity, unit_price_cents)
     SELECT $1, $2::timestamptz, line_no, product_id, product_name, quantity, unit_price
       FROM unnest($3::smallint[], $4::int[], $5::text[], $6::int[], $7::int[])
         AS t(line_no, product_id, product_name, quantity, unit_price)`,
    [
      order.orderId,
      order.createdAtKey,
      items.map((_, i) => i + 1),
      items.map((i) => i.productId),
      items.map((i) => i.productName),
      items.map((i) => i.quantity),
      items.map((i) => i.unitPriceCents),
    ],
  );
}

export async function setItemWarehouses(
  client: PoolClient,
  order: OrderKey,
  allocations: readonly { productId: number; warehouseId: number }[],
): Promise<void> {
  if (allocations.length === 0) return;
  await client.query(
    `UPDATE orders.order_items oi
        SET warehouse_id = a.warehouse_id
       FROM unnest($3::int[], $4::smallint[]) AS a(product_id, warehouse_id)
      WHERE oi.order_id = $1 AND oi.order_created_at = $2::timestamptz AND oi.product_id = a.product_id`,
    [
      order.orderId,
      order.createdAtKey,
      allocations.map((a) => a.productId),
      allocations.map((a) => a.warehouseId),
    ],
  );
}

// Le trigger orders.enforce_status_transition refuse toute transition absente
// de orders.status_transitions et alimente l'historique.
export async function updateStatus(
  client: PoolClient,
  order: OrderKey,
  status: OrderStatus,
  failureReason: string | null = null,
): Promise<OrderRow> {
  const res = await client.query<OrderRow>(
    `UPDATE orders.orders
        SET status = $3, failure_reason = $4
      WHERE order_id = $1 AND created_at = $2::timestamptz
      RETURNING ${ORDER_COLUMNS}`,
    [order.orderId, order.createdAtKey, status, failureReason],
  );
  return res.rows[0]!;
}

export async function findByRef(
  orderRef: string,
): Promise<{ order: OrderRow; customerRef: string } | undefined> {
  const rows = await query<OrderRow & { customer_ref: string }>(
    `SELECT ${orderColumns("o")}, c.customer_ref
       FROM orders.orders o
       JOIN orders.customers c ON c.customer_id = o.customer_id
      WHERE o.order_ref = $1`,
    [orderRef],
  );
  const row = rows[0];
  if (!row) return undefined;
  const { customer_ref, ...order } = row;
  return { order: order as OrderRow, customerRef: customer_ref };
}

export async function findById(
  orderId: string,
  createdAtKey: string,
): Promise<{ order: OrderRow; customerRef: string } | undefined> {
  const rows = await query<OrderRow & { customer_ref: string }>(
    `SELECT ${orderColumns("o")}, c.customer_ref
       FROM orders.orders o
       JOIN orders.customers c ON c.customer_id = o.customer_id
      WHERE o.order_id = $1 AND o.created_at = $2::timestamptz`,
    [orderId, createdAtKey],
  );
  const row = rows[0];
  if (!row) return undefined;
  const { customer_ref, ...order } = row;
  return { order: order as OrderRow, customerRef: customer_ref };
}

export async function findItems(orderId: string, createdAtKey: string): Promise<OrderItemRow[]> {
  return query<OrderItemRow>(
    `SELECT order_id, order_created_at, line_no, product_id, product_name_snapshot,
            warehouse_id, quantity, unit_price_cents, line_total_cents
       FROM orders.order_items
      WHERE order_id = $1 AND order_created_at = $2::timestamptz
      ORDER BY line_no`,
    [orderId, createdAtKey],
  );
}

export async function findStatusHistory(
  orderId: string,
  createdAtKey: string,
): Promise<StatusHistoryRow[]> {
  return query<StatusHistoryRow>(
    `SELECT from_status, to_status, reason, changed_at
       FROM orders.order_status_history
      WHERE order_id = $1 AND order_created_at = $2::timestamptz
      ORDER BY changed_at, history_id`,
    [orderId, createdAtKey],
  );
}

export async function search(filters: {
  status?: OrderStatus;
  customerRef?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<{ rows: RecentOrderRow[]; total: number }> {
  // from/to portent sur created_at, la clé de partition : une requête « du jour »
  // ne lit qu'une partition mensuelle.
  const where = `($1::orders.order_status IS NULL OR status = $1)
             AND ($2::text IS NULL OR customer_ref = $2)
             AND ($3::timestamptz IS NULL OR created_at >= $3)
             AND ($4::timestamptz IS NULL OR created_at < $4)`;
  const params = [
    filters.status ?? null,
    filters.customerRef ?? null,
    filters.from ?? null,
    filters.to ?? null,
  ];
  const [rows, counted] = await Promise.all([
    query<RecentOrderRow>(
      `SELECT order_id, order_ref, created_at, status, total_cents, item_count, channel,
              customer_ref, customer_display, shipping_region
         FROM orders.v_recent_orders
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT $5 OFFSET $6`,
      [...params, filters.limit, filters.offset],
    ),
    query<{ n: string }>(
      `SELECT count(*)::text AS n FROM orders.v_recent_orders WHERE ${where}`,
      params,
    ),
  ]);
  return { rows, total: Number(counted[0]?.n ?? 0) };
}
