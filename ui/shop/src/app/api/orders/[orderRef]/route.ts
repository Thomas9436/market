import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  COOKIE_COMMANDES,
  estUneReference,
  lireReferences,
} from "@/services/orderCookie.server";
import { getOrder, listMyOrders } from "@/services/orders.service";
import { profil } from "@/services/session.server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderRef: string }> },
): Promise<NextResponse> {
  const { orderRef } = await context.params;
  const reference = decodeURIComponent(orderRef).toUpperCase();

  if (!estUneReference(reference)) {
    return NextResponse.json({ message: "Référence de commande invalide." }, { status: 400 });
  }

  // Le compte technique pourrait lire TOUTES les commandes : c'est ici qu'on
  // s'interdit de le faire. Sans ce contrôle, la boutique ouvrirait les
  // commandes des autres clients à qui devine une référence.
  //
  // Deux façons légitimes d'y avoir droit :
  //  1. la commande a été passée depuis CE navigateur (cookie httpOnly) ;
  //  2. elle appartient au compte CONNECTÉ — c'est ce qui permet de retrouver
  //     ses commandes depuis un autre appareil, le cookie ne suivant pas.
  const boite = await cookies();
  const miennes = lireReferences(boite.get(COOKIE_COMMANDES)?.value);
  let autorise = miennes.includes(reference);

  if (!autorise) {
    const moi = await profil();
    if (moi?.email) {
      const { items } = await listMyOrders(moi.email, 200);
      autorise = items.some((commande) => commande.orderRef === reference);
    }
  }

  if (!autorise) {
    return NextResponse.json(
      { message: "Cette commande n'appartient pas à votre compte." },
      { status: 403 },
    );
  }

  const commande = await getOrder(reference);
  if (!commande) {
    return NextResponse.json({ message: "Commande introuvable." }, { status: 404 });
  }
  return NextResponse.json(commande);
}
