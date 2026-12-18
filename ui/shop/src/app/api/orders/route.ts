import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { optionsCookie } from "@/services/cookies.server";
import {
  ajouterReference,
  COOKIE_COMMANDES,
  COOKIE_DUREE_S,
} from "@/services/orderCookie.server";
import { createOrder, listMyOrders } from "@/services/orders.service";
import { profil } from "@/services/session.server";
import type { CreateOrderInput } from "@/services/orders.types";

export const dynamic = "force-dynamic";

/** Ne garde du corps reçu que ce que le contrat accepte. */
function lireEntree(corps: unknown): CreateOrderInput | undefined {
  if (typeof corps !== "object" || corps === null) return undefined;
  const brut = corps as Record<string, unknown>;
  if (!Array.isArray(brut.items)) return undefined;

  const items = brut.items.map((ligne) => {
    const l = (ligne ?? {}) as Record<string, unknown>;
    return { productId: Number(l.productId), quantity: Number(l.quantity) };
  });

  // Ni prix, ni identité : les deux viennent du serveur. Tout autre champ
  // envoyé par le navigateur est simplement ignoré.
  return {
    shippingCity: brut.shippingCity ? String(brut.shippingCity).trim().slice(0, 80) : undefined,
    shippingRegion: brut.shippingRegion
      ? String(brut.shippingRegion).trim().slice(0, 60)
      : undefined,
    items,
  };
}

/**
 * Les commandes de la personne connectée (écran « mon compte »).
 *
 * Le filtre est son courriel, lu dans la SESSION : le navigateur ne choisit
 * pas de qui il lit les commandes. Sans session, 401 — il n'y a pas de
 * commande anonyme, puisque le passage en caisse exige un compte.
 */
export async function GET(): Promise<NextResponse> {
  const moi = await profil();
  if (!moi?.email) {
    return NextResponse.json(
      { message: "Connectez-vous pour voir vos commandes." },
      { status: 401 },
    );
  }
  return NextResponse.json(await listMyOrders(moi.email));
}

/**
 * Passe une commande pour la **personne connectée**.
 *
 * Il faut une session : c'est elle qui dit qui commande (ADR-015). Avant,
 * l'écran demandait une référence client (`CUS-0000001`) — une référence que
 * personne n'a, et qui laissait surtout commander au nom de n'importe qui en
 * la devinant. Le courriel est désormais lu dans le cookie `httpOnly`, côté
 * serveur, et le navigateur n'a plus aucune prise sur l'identité de l'acheteur.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const moi = await profil();
  if (!moi?.email) {
    return NextResponse.json(
      { message: "Connectez-vous pour passer commande." },
      { status: 401 },
    );
  }

  const corps = await request.json().catch(() => undefined);
  const entree = lireEntree(corps);
  if (!entree) {
    return NextResponse.json({ message: "Commande illisible." }, { status: 400 });
  }

  // La clé d'idempotence vient du NAVIGATEUR : c'est la même pour tous les
  // réessais d'un même panier, donc un double clic ou un rechargement ne crée
  // pas deux commandes. À défaut, on en fabrique une (le contrat l'exige).
  const cle = request.headers.get("idempotency-key")?.trim() || randomUUID();

  const resultat = await createOrder(
    entree,
    { email: moi.email, fullName: moi.fullName ?? undefined },
    cle,
  );
  if (!resultat.ok) {
    return NextResponse.json({ message: resultat.message }, { status: resultat.status });
  }

  const reponse = NextResponse.json(resultat.order, { status: 201 });
  // Cette commande devient lisible depuis ce navigateur, et depuis lui seul
  // (voir orderCookie.server.ts).
  const boite = await cookies();
  reponse.cookies.set({
    name: COOKIE_COMMANDES,
    value: ajouterReference(boite.get(COOKIE_COMMANDES)?.value, resultat.order.orderRef),
    // Réglages communs (cookies.server.ts) : `Secure` n'est PAS lié à
    // `NODE_ENV`. La plateforme est locale en HTTP, et un cookie `Secure` n'y
    // serait jamais renvoyé — le suivi de commande ne marchait donc pas.
    ...optionsCookie(COOKIE_DUREE_S),
  });
  return reponse;
}
