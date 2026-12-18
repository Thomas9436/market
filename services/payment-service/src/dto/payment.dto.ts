import type { PaymentMethod, PaymentStatus } from "../entities/payment.entity.js";

export interface CreatePaymentDto {
  orderId: number;
  amountCents: number;
  currency?: "EUR";
  method: PaymentMethod;
  cardLast4?: string;
}

export interface PaymentDto {
  paymentId: string;
  orderId: number;
  amountCents: number;
  currency: "EUR";
  method: PaymentMethod;
  status: PaymentStatus;
  failureReason: string | null;
  providerRef: string | null;
  cardLast4: string | null;
  riskScore: number | null;
  createdAt: string;
  processedAt: string | null;
  refundedAt: string | null;
}

export interface PaymentListDto {
  items: PaymentDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface HealthDto {
  status: "ok";
  service: string;
  version: string;
  uptimeS: number;
}

export interface ReadinessDto {
  status: "ready";
  checks: { postgres: { status: "up"; latencyMs: number; poolIdle: number } };
}
