import { NextResponse } from "next/server";
import { gatewayFetchAsUser } from "@/services/session.server";

export const dynamic = "force-dynamic";

type Contexte = { params: Promise<{ orderRef: string }> };

/**
 * Onglet Commandes — le détail d'UNE commande et l'historique de sa saga
 * (`GET /v1/orders/{orderRef}` de l'API Commandes), avec le jeton de la
 * personne connectée : c'est l'API Commandes qui décide du 403.
 *
 * À ne pas confondre avec `/api/orders/{ref}` de la boutique, qui sert le
 * suivi d'un client avec le compte technique et ne montre que SES commandes.
 */
export async function GET(_requete: Request, { params }: Contexte): Promise<Response> {
  const { orderRef } = await params;
  if (!/^ORD-[0-9]{8}$/.test(orderRef)) {
    return NextResponse.json({ message: "Référence de commande invalide." }, { status: 400 });
  }
  const reponse = await gatewayFetchAsUser(`/v1/orders/${orderRef}`);
  return new Response(await reponse.text(), {
    status: reponse.status,
    headers: {
      "content-type": reponse.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}
