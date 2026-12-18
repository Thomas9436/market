import { NextResponse } from "next/server";
import { profil } from "@/services/session.server";

export const dynamic = "force-dynamic";

/**
 * Qui est connecté, et quels onglets le serveur l'autorise à voir.
 *
 * Personne n'est connecté ? La réponse est `200 { connected: false }`, pas un
 * 401 : « il n'y a pas de session » est une réponse valable à la question
 * posée, et c'est l'état NORMAL d'un visiteur de la boutique. Un 401 faisait
 * écrire une erreur rouge dans la console du navigateur sur chaque page
 * publique — du bruit qui ressemble à une panne alors que tout va bien.
 *
 * Le profil, lui, vient toujours du serveur : le jeton est dans un cookie
 * `httpOnly`, illisible depuis la page, donc le navigateur ne peut pas se
 * mentir à lui-même sur ses propres droits.
 */
export async function GET(): Promise<NextResponse> {
  const moi = await profil();
  if (!moi) return NextResponse.json({ connected: false });
  return NextResponse.json({ ...moi, connected: true });
}
