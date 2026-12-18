// ⚠️ SERVEUR UNIQUEMENT.
//
// À qui appartient une commande, alors qu'il n'y a pas de compte client ?
//
// La boutique commande avec le compte technique `svc-shop`, qui a le droit de
// LIRE n'importe quelle commande. Si le BFF servait `GET /api/orders/{ref}`
// sans condition, n'importe qui pourrait énumérer `ORD-00010001`,
// `ORD-00010002`… et lire les commandes des autres. Ce serait une fuite de
// données personnelles créée par le front, pas par les services.
//
// Tant qu'il n'existe pas de compte client (question ouverte n° 3 du
// CLAUDE.md), la règle est donc : **on ne peut relire que les commandes
// passées depuis CE navigateur**. Leurs références sont gardées dans un cookie
// `httpOnly` — illisible par JavaScript, donc insensible à une injection de
// script — et le BFF refuse toute référence absente de ce cookie.

import { ORDER_REF_PATTERN } from "@/utils/commande";

export const COOKIE_COMMANDES = "market_commandes";

/** 30 jours : le temps qu'un client revienne voir où en est sa commande. */
export const COOKIE_DUREE_S = 60 * 60 * 24 * 30;

/** Au-delà, on oublie les plus anciennes : un cookie n'est pas une base. */
export const MAX_REFS = 20;

export function estUneReference(valeur: string): boolean {
  return ORDER_REF_PATTERN.test(valeur);
}

/** Références contenues dans le cookie, nettoyées de tout ce qui n'en est pas. */
export function lireReferences(cookie: string | undefined): string[] {
  if (!cookie) return [];
  return cookie
    .split(",")
    .map((r) => r.trim())
    .filter(estUneReference)
    .slice(0, MAX_REFS);
}

/** Ajoute une référence en tête, sans doublon, et borne la liste. */
export function ajouterReference(cookie: string | undefined, reference: string): string {
  const existantes = lireReferences(cookie).filter((r) => r !== reference);
  return [reference, ...existantes].slice(0, MAX_REFS).join(",");
}
