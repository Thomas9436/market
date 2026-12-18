import { query, withTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { sagaOutcomes, sagaStepDuration } from "../config/metrics.js";
import type {
  CreateOrderDto,
  OrderDetailDto,
  OrderDto,
  OrderListDto,
} from "../dto/order.dto.js";
import type { OrderRow, OrderStatus } from "../entities/order.entity.js";
import {
  BadRequestError,
  IdempotencyKeyReuseError,
  InsufficientStockError,
  NotFoundError,
  RequestInProgressError,
} from "../exceptions/errors.js";
import { priceItems } from "../clients/catalogClient.js";
import * as paymentClient from "../clients/paymentClient.js";
import * as stockClient from "../clients/stockClient.js";
import { writeAppLog } from "../repositories/appLog.repository.js";
import * as idempotency from "../repositories/idempotency.repository.js";
import * as orders from "../repositories/order.repository.js";
import { insertEvent } from "../repositories/outbox.repository.js";
import { requestHash } from "./requestHash.js";

const STALE_IN_PROGRESS_SECONDS = 120;
const MAX_ITEMS_PER_ORDER = 50;

async function measure<T>(step: string, fn: () => Promise<T>): Promise<T> {
  const started = process.hrtime.bigint();
  try {
    const result = await fn();
    sagaStepDuration.observe(
      { step, result: "ok" },
      Number(process.hrtime.bigint() - started) / 1e9,
    );
    return result;
  } catch (err) {
    sagaStepDuration.observe(
      { step, result: "error" },
      Number(process.hrtime.bigint() - started) / 1e9,
    );
    throw err;
  }
}

async function paymentIdOf(orderId: number): Promise<string | null> {
  // Le paiement appartient à un autre service : on ne lit pas sa base. Son
  // identifiant est conservé dans l'outbox au moment de l'encaissement.
  const rows = await query<{ payment_id: string }>(
    `SELECT payload->>'payment_id' AS payment_id
       FROM orders.outbox
      WHERE aggregate_id = $1 AND payload ? 'payment_id'
      ORDER BY created_at DESC LIMIT 1`,
    [String(orderId)],
  );
  return rows[0]?.payment_id ?? null;
}

async function buildOrderDto(order: OrderRow, customerRef: string): Promise<OrderDto> {
  const [items, paymentId] = await Promise.all([
    orders.findItems(order.order_id, order.created_at_key),
    paymentIdOf(Number(order.order_id)),
  ]);
  return orders.toOrderDto(order, customerRef, items, paymentId);
}

export async function createOrder(
  input: CreateOrderDto,
  idempotencyKey: string,
): Promise<{ order: OrderDto; replayed: boolean }> {
  const hash = requestHash(input);

  const existing = await idempotency.find(idempotencyKey);
  if (existing) {
    if (existing.request_hash !== hash) throw new IdempotencyKeyReuseError();
    if (existing.response_status === idempotency.IN_PROGRESS) {
      if (!(await idempotency.isStale(existing, STALE_IN_PROGRESS_SECONDS))) {
        throw new RequestInProgressError();
      }
      // Saga interrompue : on reprend là où elle s'est arrêtée plutôt que de
      // bloquer la clé définitivement.
      logger().warn({ idempotencyKey }, "Reprise d'une saga interrompue");
    } else {
      const found = await orders.findById(existing.order_id, existing.order_created_at_key);
      if (found) {
        sagaOutcomes.inc({ outcome: "replayed" });
        return { order: await buildOrderDto(found.order, found.customerRef), replayed: true };
      }
    }
  }

  // Qui commande ? Deux voies, et une seule vérité : `orders.customers`.
  //
  //  - `customerRef` : la référence est connue de l'appelant (batch, curl,
  //    reprise de données). Elle doit exister, sinon 404.
  //  - `customerEmail` : la boutique transmet le courriel de la personne
  //    connectée, et la ligne client est retrouvée ou créée au premier achat
  //    (ADR-015). Le visiteur n'a aucune référence à saisir.
  //
  // Le reste de la saga ne connaît que `customerRef` : la résolution s'arrête
  // ici.
  let customerRef: string;
  let customer: { customerId: string; region: string | null } | undefined;

  if (input.customerRef) {
    customerRef = input.customerRef;
    customer = await orders.findCustomer(customerRef);
    if (!customer) throw new NotFoundError(`Client ${customerRef} inconnu.`);
  } else if (input.customerEmail) {
    const resolu = await orders.findOrCreateCustomerByEmail(
      input.customerEmail,
      input.customerName,
    );
    customerRef = resolu.customerRef;
    customer = { customerId: resolu.customerId, region: resolu.region };
  } else {
    // Le contrat l'interdit déjà (`anyOf`) : ce garde-fou protège les appels
    // internes, qui ne passent pas par la validation du contrat.
    throw new BadRequestError("Indiquez customerRef ou customerEmail.");
  }

  // 1. Prix et noms viennent du catalogue : le client n'envoie jamais de prix.
  const catalog = await measure("catalog", () => priceItems(input.items));

  const lines = input.items.map((item) => {
    const product = catalog.get(item.productId)!;
    return {
      productId: item.productId,
      productName: product.name,
      quantity: item.quantity,
      unitPriceCents: product.priceCents,
    };
  });
  const totalCents = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
  // item_count = NOMBRE DE LIGNES, comme la vue orders.v_recent_orders, le
  // générateur de données et l'invariant 2 de verify.sql (`o.item_count <> i.n`).
  // La somme des quantités est une autre grandeur : elle sert au garde-fou
  // ci-dessous, elle n'est pas stockée.
  const itemCount = lines.length;
  const totalQuantity = lines.reduce((sum, l) => sum + l.quantity, 0);

  // Le contrat impose au plus 50 lignes ET au plus 50 articles au total, et la
  // base impose CHECK (item_count BETWEEN 1 AND 50) sur le nombre de lignes.
  // Sans ces contrôles, la commande partirait en base et reviendrait en
  // violation de contrainte, message incompréhensible pour l'appelant.
  if (itemCount > MAX_ITEMS_PER_ORDER) {
    throw new BadRequestError(
      `Une commande ne peut pas dépasser ${MAX_ITEMS_PER_ORDER} lignes (reçu ${itemCount}).`,
      { itemCount, maxItemCount: MAX_ITEMS_PER_ORDER },
    );
  }
  if (totalQuantity > MAX_ITEMS_PER_ORDER) {
    throw new BadRequestError(
      `Une commande ne peut pas dépasser ${MAX_ITEMS_PER_ORDER} articles au total (reçu ${totalQuantity}).`,
      { totalQuantity, maxItemCount: MAX_ITEMS_PER_ORDER },
    );
  }

  // 2. Commande + lignes + événement + clé d'idempotence : UNE transaction.
  const created = existing
    ? (await orders.findById(existing.order_id, existing.order_created_at_key))!.order
    : await measure("persist", () =>
        withTransaction(async (client) => {
          const order = await orders.insertOrder(client, {
            customerId: customer.customerId,
            channel: input.channel ?? "WEB",
            itemCount,
            totalCents,
            shippingCity: input.shippingCity ?? null,
            shippingRegion: input.shippingRegion ?? null,
          });
          await orders.insertItems(client, orders.orderKeyOf(order), lines);
          await insertEvent(client, {
            aggregateId: order.order_id,
            eventType: "order_created",
            payload: {
              order_ref: order.order_ref,
              customer_ref: customerRef,
              total_cents: totalCents,
              item_count: itemCount,
              total_quantity: totalQuantity,
              items: lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
            },
          });
          await idempotency.insert(client, {
            key: idempotencyKey,
            requestHash: hash,
            orderId: order.order_id,
            orderCreatedAtKey: order.created_at_key,
          });
          return order;
        }),
      );

  const orderId = Number(created.order_id);
  const orderKey = orders.orderKeyOf(created);
  let current = created;

  try {
    // 3. Réservation du stock.
    const reservations = await measure("stock", () =>
      stockClient.reserve({
        orderId,
        preferredRegion: input.shippingRegion ?? customer.region,
        items: input.items,
      }),
    );
    current = await withTransaction(async (client) => {
      await orders.setItemWarehouses(
        client,
        orderKey,
        reservations.map((r) => ({ productId: r.productId, warehouseId: r.warehouseId })),
      );
      return orders.updateStatus(client, orderKey, "STOCK_RESERVED");
    });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      // Rien n'a été réservé : la commande est annulée, pas laissée en attente.
      await withTransaction(async (client) => {
        await orders.updateStatus(client, orderKey, "CANCELLED", "insufficient_stock");
        await insertEvent(client, {
          aggregateId: created.order_id,
          eventType: "order_cancelled",
          payload: { order_ref: created.order_ref, reason: "insufficient_stock" },
        });
      });
      await idempotency.complete(idempotencyKey, 409);
      sagaOutcomes.inc({ outcome: "insufficient_stock" });
      await writeAppLog({
        level: "WARN",
        event: "saga.cancelled",
        message: `Commande ${created.order_ref} annulée : stock insuffisant.`,
        httpMethod: "POST",
        httpPath: "/v1/orders",
        statusCode: 409,
        attributes: { orderRef: created.order_ref },
      });
    } else {
      sagaOutcomes.inc({ outcome: "stock_unavailable" });
    }
    throw err;
  }

  // 4. Paiement. Un refus est un résultat métier : la saga se termine par une
  // compensation, pas par une erreur HTTP.
  let payment: paymentClient.PaymentResult;
  try {
    payment = await measure("payment", () =>
      paymentClient.charge({ orderId, amountCents: current.total_cents }),
    );
  } catch (err) {
    // Paiement injoignable : on rend le stock pour ne pas le laisser bloqué,
    // puis on remonte le 503. La commande reste STOCK_RESERVED et la même
    // Idempotency-Key permet de reprendre.
    await stockClient.release(orderId, "payment_unreachable").catch((releaseErr) => {
      logger().error({ err: releaseErr, orderId }, "Compensation du stock impossible");
    });
    sagaOutcomes.inc({ outcome: "payment_unavailable" });
    throw err;
  }

  if (payment.status === "AUTHORIZED") {
    current = await withTransaction(async (client) => {
      const updated = await orders.updateStatus(client, orderKey, "PAID");
      await insertEvent(client, {
        aggregateId: created.order_id,
        eventType: "order_paid",
        payload: {
          order_ref: created.order_ref,
          payment_id: payment.paymentId,
          total_cents: current.total_cents,
        },
      });
      return updated;
    });
    await idempotency.complete(idempotencyKey, 201);
    sagaOutcomes.inc({ outcome: "paid" });
    await writeAppLog({
      level: "INFO",
      event: "saga.paid",
      message: `Commande ${created.order_ref} payée.`,
      httpMethod: "POST",
      httpPath: "/v1/orders",
      statusCode: 201,
      attributes: { orderRef: created.order_ref, paymentId: payment.paymentId },
    });
    return { order: await buildOrderDto(current, customerRef), replayed: false };
  }

  // Paiement refusé : compensation, puis réponse 201 avec PAYMENT_FAILED.
  const reason = payment.failureReason ?? "payment_refused";
  await measure("compensation", () => stockClient.release(orderId, reason));
  current = await withTransaction(async (client) => {
    const updated = await orders.updateStatus(client, orderKey, "PAYMENT_FAILED", reason);
    await insertEvent(client, {
      aggregateId: created.order_id,
      eventType: "payment_refused",
      payload: {
        order_ref: created.order_ref,
        payment_id: payment.paymentId,
        reason,
        total_cents: current.total_cents,
      },
    });
    return updated;
  });
  await idempotency.complete(idempotencyKey, 201);
  sagaOutcomes.inc({ outcome: "payment_failed" });
  await writeAppLog({
    level: "WARN",
    event: "saga.payment_failed",
    message: `Paiement refusé (${reason}) pour ${created.order_ref} : stock rendu.`,
    httpMethod: "POST",
    httpPath: "/v1/orders",
    statusCode: 201,
    attributes: { orderRef: created.order_ref, reason, paymentId: payment.paymentId },
  });
  return { order: await buildOrderDto(current, customerRef), replayed: false };
}

export async function getOrder(orderRef: string): Promise<OrderDetailDto> {
  const found = await orders.findByRef(orderRef);
  if (!found) throw new NotFoundError(`Commande ${orderRef} inconnue.`);
  const dto = await buildOrderDto(found.order, found.customerRef);
  const history = await orders.findStatusHistory(found.order.order_id, found.order.created_at_key);
  return {
    ...dto,
    statusHistory: history.map((h) => ({
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      changedAt: h.changed_at.toISOString(),
    })),
  };
}

export async function listOrders(filters: {
  status?: OrderStatus;
  customerRef?: string;
  customerEmail?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<OrderListDto> {
  // Le courriel est traduit en référence client AVANT la requête : la vue
  // `v_recent_orders` n'expose pas l'email, et c'est volontaire (elle abrège
  // déjà le nom du client). Un courriel inconnu donne une liste vide — on ne
  // dit pas si ce client existe.
  let { customerRef } = filters;
  if (!customerRef && filters.customerEmail) {
    customerRef = await orders.findCustomerRefByEmail(filters.customerEmail);
    if (!customerRef) {
      return { items: [], total: 0, limit: filters.limit, offset: filters.offset };
    }
  }

  const { rows, total } = await orders.search({ ...filters, customerRef });
  return {
    items: rows.map(orders.toSummaryDto),
    total,
    limit: filters.limit,
    offset: filters.offset,
  };
}

export function sagaTimeoutSeconds(): number {
  return Math.ceil(env().HTTP_TIMEOUT_MS / 1000);
}
