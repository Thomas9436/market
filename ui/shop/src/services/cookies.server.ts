// ⚠️ SERVEUR UNIQUEMENT. Réglages communs des cookies posés par le BFF.
//
// Pourquoi ce fichier existe : l'attribut `Secure` empêche le navigateur de
// renvoyer un cookie sur une connexion **non chiffrée**. Or la plateforme est
// locale et en HTTP (`http://localhost:3000`), tandis que le conteneur tourne
// avec `NODE_ENV=production`. Lier `secure` à `NODE_ENV`, comme on le fait
// d'instinct, posait donc des cookies que le navigateur gardait… et ne
// renvoyait jamais : la session de connexion et le suivi de commande ne
// pouvaient pas fonctionner, sans aucune erreur visible.
//
// Le drapeau est donc explicite. En local il vaut `false` ; derrière un TLS
// (déploiement Kubernetes décrit dans le dossier), on pose
// `SHOP_COOKIE_SECURE=true` et rien d'autre ne change.
//
// `httpOnly` et `sameSite`, eux, ne sont jamais relâchés : ils ne dépendent pas
// du transport.
export const COOKIE_SECURE = process.env.SHOP_COOKIE_SECURE === "true";

/** Options communes : `httpOnly` + `SameSite=Lax`, sur tout le site. */
export function optionsCookie(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: COOKIE_SECURE,
    path: "/",
    maxAge,
  };
}
