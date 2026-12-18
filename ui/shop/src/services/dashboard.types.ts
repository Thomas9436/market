// Formes servies par le BFF du dashboard, telles que le contrat les décrit
// (contracts/openapi/dashboard.v1.yaml). Rien n'est inventé ici : si un champ
// manque à l'écran, il manque au contrat.

export interface DaySales {
  count: number;
  revenueCents: number;
  averageBasketCents: number | null;
  unitsSold: number;
}

export interface NearStockout {
  productId: number;
  available: number;
  safetyStock: number;
}

export interface StockHealth {
  productsTracked: number;
  outOfStock: number;
  nearStockout: number;
  stockoutRatePct: number | null;
  nextStockouts: NearStockout[];
}

export interface WarehousesHealth {
  total: number;
  saturated: number;
  saturatedCodes: string[];
}

/** D'où vient un bloc des chiffres du jour (contrat : `SummarySource`). */
export interface SummarySource {
  kind: "stream" | "batch";
  generatedAt: string;
  job: string;
  streamSince?: string | null;
  batchBaseAt?: string | null;
  ordersFromStream?: number | null;
}

export interface DayComparison {
  day: string;
  orders: number;
  postgresOrders: number;
  revenueCents: number;
  postgresRevenueCents: number;
  matches?: boolean | null;
}

export interface DailyReconciliation {
  checkedAt: string;
  daysChecked: number;
  closedDaysMatch: boolean;
  mismatches: DayComparison[];
  currentDay?: DayComparison | null;
}

export interface DashboardSummary {
  day: string;
  timezone: string;
  generatedAt: string;
  orders: DaySales;
  stock: StockHealth;
  warehouses: WarehousesHealth;
  sources: {
    orders: SummarySource;
    stock: SummarySource;
  };
  reconciliation?: DailyReconciliation | null;
}

export interface HourlyOrderCount {
  hourStart: string;
  orderCount: number;
}

export interface OverviewOrders {
  day: string;
  timezone: string;
  hourlyOrders: HourlyOrderCount[];
}

export type AlertKind = "OUT_OF_STOCK" | "NEAR_STOCKOUT" | "WAREHOUSE_SATURATED";

export interface StockAlert {
  kind: AlertKind;
  severity: "CRITIQUE" | "ALERTE";
  productId?: number | null;
  warehouseId?: number | null;
  code?: string | null;
  available?: number | null;
  threshold?: number | null;
  fillRatePct?: number | null;
  lastEventAt?: string | null;
}

export interface AlertsSnapshot {
  generatedAt: string;
  counts: { outOfStock: number; nearStockout: number; warehousesSaturated: number };
  truncated: boolean;
  alerts: StockAlert[];
}

export interface AbandonedCart {
  kind: "ABANDONED_CART";
  severity: "ALERTE";
  sessionId: string;
  sessionStart?: string | null;
  lastSeenAt: string;
  clicks?: number;
  cartAdds?: number;
  unitsInCart?: number;
  products?: number[];
}

export interface FraudSpike {
  kind: "FRAUD_SPIKE";
  severity: "CRITIQUE";
  customerRef: string;
  refusedCount: number;
  refusedCents?: number;
  windowStart: string;
  windowEnd: string;
  lastSeenAt?: string | null;
  orderRefs?: string[];
  reasons?: string[];
}

export interface ShopActivity {
  generatedAt: string;
  window: { sessionGap: string; watermark: string };
  funnel: {
    closedSessions: number;
    sessionsWithCart: number;
    checkoutsStarted: number;
    abandonedCarts: number;
    abandonRatePct?: number | null;
    firstSessionAt?: string | null;
    lastSessionAt?: string | null;
  };
  counts: { abandonedCarts: number; fraudSpikes: number };
  truncated: boolean;
  abandonedCarts: AbandonedCart[];
  fraudSpikes: FraudSpike[];
  topProductsViewed?: { productId: number; sessions: number }[];
}

export interface StreamHealth {
  flux: string;
  topic: string;
  job: string;
  generatedAt: string;
  messagesPublished: number;
  messagesIngested: number;
  rowsRaw?: number;
  duplicatesKept?: number;
  lagMessages: number;
  messagesPerSecond?: number | null;
  invalidMessages?: number | null;
  lastMessageAt?: string | null;
}

export interface WarehouseStatus {
  warehouseId: number;
  code: string;
  unitsInStock: number | null;
  capacityUnits: number | null;
  fillRatePct: number | null;
  alertThresholdPct?: number | null;
  overCapacityThreshold: boolean | null;
  lastEventAt?: string | null;
}

export interface ServiceHealth {
  service: string;
  up: boolean;
  status: "OK" | "DEGRADE" | "KO";
  requestsPerSecond?: number | null;
  errorRatePct?: number | null;
  latencyP95Ms?: number | null;
}

export type OrderStatus =
  | "PENDING"
  | "STOCK_RESERVED"
  | "PAID"
  | "PAYMENT_FAILED"
  | "IN_PREPARATION"
  | "SHIPPED"
  | "DELIVERED"
  | "CANCELLED";

/**
 * Une ligne de `GET /v1/orders` (API Commandes, **pas** le Lakehouse) : l'onglet
 * Commandes affiche les vraies lignes de `orders.orders`, vues par la vue
 * `orders.v_recent_orders`.
 *
 * `customerDisplay` est un nom abrégé (« Léa M. ») : l'API ne renvoie jamais
 * l'email ni le nom complet du client.
 */
export interface OrderRow {
  orderId: number;
  orderRef: string;
  customerRef: string;
  customerDisplay?: string;
  status: OrderStatus;
  channel: string;
  itemCount: number;
  totalCents: number;
  shippingRegion?: string | null;
  createdAt: string;
}

export interface OrderPage {
  items: OrderRow[];
  total: number;
  limit: number;
  offset: number;
}

/** Une ligne de l'onglet Catalogue (API GraphQL du catalogue). */
export interface CatalogProduct {
  productId: number;
  sku: string;
  name: string;
  brand: string;
  category: string;
  priceCents: number;
  currency: string;
  status: string;
  updatedAt: string;
}

/** `GET /v1/dashboard/sales-history` — historique des ventes (batch). */
export interface SalesDay {
  day: string;
  orders: number;
  revenueCents: number;
  unitsSold: number;
  averageBasketCents?: number | null;
}

export interface SalesTotals {
  fromDay: string;
  toDay: string;
  orders: number;
  revenueCents: number;
  unitsSold: number;
  averageBasketCents?: number | null;
}

export interface SalesHistory {
  generatedAt: string;
  timezone: string;
  periodDays: number;
  days: SalesDay[];
  totals: SalesTotals;
  previous: SalesTotals;
  topProducts: { productId: number; orders: number; revenueCents: number; unitsSold: number }[];
  warehouses: { warehouseId?: number | null; code: string; revenueCents: number; unitsSold: number }[];
  channels: { channel: "WEB" | "MOBILE_APP" | "MARKETPLACE"; orders: number; revenueCents: number }[];
}

/** `GET /v1/dashboard/services/timeseries` — courbes Prometheus (admin). */
export interface TimeSerie {
  label: string;
  points: { t: number; v: number | null }[];
}

export interface ServicesTimeseries {
  generatedAt: string;
  stepSeconds: number;
  minutes: number;
  throughput: TimeSerie[];
  latencyP95: TimeSerie[];
  gateway: TimeSerie[];
  resilience: TimeSerie[];
}

/** `GET /v1/dashboard/lakehouse` — catalogue de données et historique Delta. */
export interface LakeDataset {
  path: string;
  zone: string;
  format: string;
  description: string;
  source: string;
  owner: string;
  job: string;
  personalData: string;
  state: string;
  lastUpdatedAt?: string | null;
  rows?: number | null;
  deltaVersion?: number | null;
}

export interface DeltaTableHistory {
  table: string;
  latestVersion?: number | null;
  versions: { version: number; timestamp: string; operation: string; rowsWritten?: number | null }[];
}

export interface LakehouseOverview {
  generatedAt: string;
  catalogGeneratedAt: string;
  zones: { zone: "raw" | "staging" | "curated" | "consumption"; rule: string; datasets: number }[];
  datasets: LakeDataset[];
  uncataloged: string[];
  history: DeltaTableHistory[];
}

/** `GET /v1/orders/{orderRef}` vu par l'onglet Commandes : la saga, transition par transition. */
export interface OrderDetailRow extends OrderRow {
  failureReason?: string | null;
  statusHistory: { fromStatus?: OrderStatus | null; toStatus: OrderStatus; reason?: string | null; changedAt: string }[];
}

/** `GET /v1/dashboard/order-journey` — la commande dans Kafka et le Lakehouse. */
export interface OrderJourney {
  orderRef: string;
  checkedAt: string;
  traceId: string | null;
  duplicatesKept: number;
  events: {
    eventId: string;
    eventType: string;
    occurredAt: string | null;
    kafkaPartition: number;
    kafkaOffset: number;
    kafkaTimestamp: string;
    ingestedAt: string;
    traceId?: string | null;
  }[];
  registries: {
    created: { present: boolean; eventId?: string | null; kafkaOffset?: number | null };
    paid: { present: boolean; eventId?: string | null; kafkaOffset?: number | null };
  };
}
