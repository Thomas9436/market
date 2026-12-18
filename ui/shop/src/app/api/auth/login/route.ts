import { NextResponse } from "next/server";
import { connecter, poserSession, profil } from "@/services/session.server";

export const dynamic = "force-dynamic";

/**
 * Connexion de l'utilisateur. Le mot de passe traverse ce route handler et
 * s'arrête là : il part vers la gateway, il n'est ni journalisé, ni renvoyé, ni
 * gardé. Les jetons rendus par `auth-service` sont posés dans des cookies
 * **httpOnly** — le navigateur ne les voit jamais (ADR-011).
 */
export async function POST(request: Request): Promise<NextResponse> {
  const corps = (await request.json().catch(() => undefined)) as
    | { email?: unknown; password?: unknown }
    | undefined;

  const email = typeof corps?.email === "string" ? corps.email.trim() : "";
  const password = typeof corps?.password === "string" ? corps.password : "";
  if (!email || !password) {
    return NextResponse.json({ message: "Email et mot de passe requis." }, { status: 400 });
  }

  try {
    await poserSession(await connecter(email, password));
  } catch (err) {
    const statut = (err as { status?: number }).status ?? 503;
    // Un 401 d'auth-service se dit « identifiants invalides » et rien de plus :
    // ne jamais indiquer si c'est l'email ou le mot de passe qui est faux.
    const message =
      statut === 401
        ? "Email ou mot de passe invalide."
        : statut === 423
          ? "Compte verrouillé après plusieurs échecs. Réessayez plus tard."
          : statut === 429
            ? "Trop de tentatives de connexion. Réessayez dans une minute."
            : "Service d'authentification indisponible.";
    return NextResponse.json({ message }, { status: statut });
  }

  // On renvoie le profil calculé par le SERVEUR (rôles + onglets autorisés) :
  // l'interface n'a rien à déduire du jeton, qu'elle ne peut d'ailleurs pas lire.
  const moi = await profil();
  if (!moi) {
    return NextResponse.json({ message: "Profil illisible après connexion." }, { status: 503 });
  }
  return NextResponse.json(moi);
}
