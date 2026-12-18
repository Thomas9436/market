import { NextResponse } from "next/server";
import { gatewayFetchAsUser } from "@/services/session.server";

export const dynamic = "force-dynamic";

/**
 * Liste BLANCHE des lectures du dashboard, du chemin vu par le navigateur vers
 * le chemin de la gateway. Pas de `PathPrefix` qui laisserait tout passer :
 * même principe que `gateway/dynamic/dashboard.yml`, seule une route écrite ici
 * est joignable. Les paramètres de requête (`?day=`) sont transmis tels quels.
 *
 * Tout part avec le jeton de l'UTILISATEUR connecté, jamais avec le compte
 * technique de la boutique : c'est le service appelé qui rend le 403, et il doit
 * le rendre sur le bon rôle.
 */
const ROUTES: Record<string, string> = {
  summary: "/api/v1/dashboard/summary",
  "overview/orders": "/api/v1/dashboard/overview/orders",
  alerts: "/api/v1/dashboard/alerts",
  "shop-activity": "/api/v1/dashboard/shop-activity",
  stream: "/api/v1/dashboard/stream",
  logistics: "/api/v1/dashboard/logistics",
  services: "/api/v1/dashboard/services",
  "services/timeseries": "/api/v1/dashboard/services/timeseries",
  "sales-history": "/api/v1/dashboard/sales-history",
  lakehouse: "/api/v1/dashboard/lakehouse",
  "order-journey": "/api/v1/dashboard/order-journey",
  // Onglet Commandes : l'API Commandes elle-même, pas un agrégat du Lakehouse.
  // Les commandes récentes doivent être les vraies lignes de `orders.orders`.
  orders: "/v1/orders",
  warehouses: "/v1/warehouses",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ chemin: string[] }> },
): Promise<Response> {
  const { chemin } = await params;
  const cible = ROUTES[chemin.join("/")];
  if (!cible) {
    return NextResponse.json({ message: "Route de dashboard inconnue." }, { status: 404 });
  }

  const requete = new URL(request.url).search;
  const reponse = await gatewayFetchAsUser(`${cible}${requete}`);

  // La réponse du service est relayée TELLE QUELLE, code compris : un 403 doit
  // rester un 403 jusqu'au navigateur. Le traduire en écran vide masquerait
  // précisément ce que le jury vient vérifier.
  const corps = await reponse.text();
  return new Response(corps, {
    status: reponse.status,
    headers: {
      "content-type": reponse.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}
