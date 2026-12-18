import type { OrderStatus, SalesChannel } from "../entities/order.entity.js";

export interface CreateOrderDto {
  /** Référence existante (`CUS-0000001`) : voie des appels techniques. */
  customerRef?: string;
  /**
   * Courriel de la personne connectée : voie de la boutique. Le service
   * retrouve la ligne de `orders.customers` par ce courriel, ou la crée au
   * premier achat. Le visiteur n'a donc aucune référence à saisir (ADR-015).
   */
  customerEmail?: string;
  /** Nom complet, utilisé seulement à la création d'une ligne client. */
  customerName?: string;
  channel?: SalesChannel;
  shippingCity?: string;
  shippingRegion?: string;
  items: { productId: number; quantity: number }[];
}

export interface OrderItemDto {
  lineNo: number;
  productId: number;
  productNameSnapshot: string;
  warehouseId: number | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface OrderDto {
  orderId: number;
  orderRef: string;
  customerRef: string;
  status: OrderStatus;
  channel: SalesChannel;
  itemCount: number;
  totalCents: number;
  currency: "EUR";
  shippingCity: string | null;
  shippingRegion: string | null;
  failureReason: string | null;
  paymentId: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemDto[];
}

export interface OrderDetailDto extends OrderDto {
  statusHistory: {
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    reason: string | null;
    changedAt: string;
  }[];
}

export interface OrderSummaryDto {
  orderId: number;
  orderRef: string;
  customerRef: string;
  customerDisplay: string;
  status: OrderStatus;
  channel: SalesChannel;
  itemCount: number;
  totalCents: number;
  shippingRegion: string | null;
  createdAt: string;
}

export interface OrderListDto {
  items: OrderSummaryDto[];
  total: number;
  limit: number;
  offset: number;
}
