// ⚠️ SERVEUR UNIQUEMENT. Ce fichier manipule les jetons de l'utilisateur
// connecté : il ne doit jamais être importé par un composant client.
//
// Règle du projet (ADR-011) : le jeton de l'utilisateur vit dans un cookie
// **httpOnly**, jamais dans `localStorage` et jamais dans le code de la page.
// Un script injecté dans la page ne peut donc pas le lire — c'est toute la
// différence avec un jeton rangé côté navigateur.
//
// Deux comptes se croisent dans cette boutique :
//   - le compte technique `svc-shop` (gateway.server.ts) pour la vitrine, qu'un
//     visiteur anonyme utilise sans le savoir ;
//   - le jeton de l'utilisateur connecté, ici, pour tout ce qui est réservé à
//     un rôle (les onglets du dashboard).
// Ne jamais servir une donnée d'onglet avec le compte technique : ce serait
// contourner le RBAC avec les droits de la boutique.
import { cookies } from "next/headers";

import { optionsCookie } from "./cookies.server";
import { gatewayConfig } from "./gateway.server";
import type { Me, TokenResponse } from "./auth.types";

/** Jeton d'accès de l'utilisateur (15 min). */
export const COOKIE_SESSION = "market_session";
/** Jeton de rafraîchissement (8 h) : sert à prolonger sans redemander le mot de passe. */
export const COOKIE_REFRESH = "market_refresh";

/** Jeton de l'utilisateur connecté, ou `undefined` s'il ne l'est pas. */
export async function sessionToken(): Promise<string | undefined> {
  const magasin = await cookies();
  return magasin.get(COOKIE_SESSION)?.value;
}

export async function poserSession(jetons: TokenResponse): Promise<void> {
  const magasin = await cookies();
  magasin.set(COOKIE_SESSION, jetons.accessToken, optionsCookie(jetons.expiresIn));
  magasin.set(COOKIE_REFRESH, jetons.refreshToken, optionsCookie(jetons.refreshExpiresIn));
}

export async function effacerSession(): Promise<string | undefined> {
  const magasin = await cookies();
  const refresh = magasin.get(COOKIE_REFRESH)?.value;
  magasin.delete(COOKIE_SESSION);
  magasin.delete(COOKIE_REFRESH);
  return refresh;
}

/** Connexion : `POST /v1/auth/login` à travers la gateway. */
export async function connecter(email: string, password: string): Promise<TokenResponse> {
  const { baseUrl, timeoutMs } = gatewayConfig();
  const res = await fetch(`${baseUrl}/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  if (!res.ok) {
    // Le mot de passe ne doit jamais finir dans un log ni dans un message
    // d'erreur : on ne garde que le code rendu par auth-service.
    const erreur = new Error(`Connexion refusée (${res.status}).`) as Error & { status: number };
    erreur.status = res.status;
    throw erreur;
  }
  return (await res.json()) as TokenResponse;
}

/** Déconnexion : révoque le jeton de rafraîchissement côté serveur. */
export async function deconnecter(refreshToken: string): Promise<void> {
  const { baseUrl, timeoutMs } = gatewayConfig();
  await fetch(`${baseUrl}/v1/auth/logout`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  }).catch(() => undefined); // Déjà expiré : la session locale est effacée quand même.
}

/**
 * Profil courant, **tel que le serveur le calcule** : `GET /v1/me` renvoie les
 * rôles ET la liste des onglets autorisés (`allowedTabs`). L'interface ne décide
 * donc rien ; elle affiche ce que la matrice RBAC du serveur lui dit.
 */
export async function profil(): Promise<Me | undefined> {
  const jeton = await sessionToken();
  if (!jeton) return undefined;

  const { baseUrl, timeoutMs } = gatewayConfig();
  const res = await fetch(`${baseUrl}/v1/me`, {
    headers: { accept: "application/json", authorization: `Bearer ${jeton}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  // 401 : jeton expiré. On ne rafraîchit pas ici en silence — la page de
  // connexion reprend la main, et l'utilisateur voit ce qui se passe.
  if (!res.ok) return undefined;
  return (await res.json()) as Me;
}

/**
 * Appel à la gateway avec le jeton de l'UTILISATEUR. Renvoie `401` sans appeler
 * la gateway si personne n'est connecté : le compte technique ne doit jamais
 * servir de repli pour une route d'onglet.
 */
export async function gatewayFetchAsUser(path: string, init?: RequestInit): Promise<Response> {
  const jeton = await sessionToken();
  if (!jeton) {
    return Response.json(
      {
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        detail: "Connexion requise.",
      },
      { status: 401, headers: { "content-type": "application/problem+json" } },
    );
  }

  const { baseUrl, timeoutMs } = gatewayConfig();
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.headers ?? {}),
      authorization: `Bearer ${jeton}`,
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
}
