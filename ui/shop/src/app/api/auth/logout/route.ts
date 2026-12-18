import { NextResponse } from "next/server";
import { deconnecter, effacerSession } from "@/services/session.server";

export const dynamic = "force-dynamic";

/**
 * Déconnexion. Les cookies sont effacés **et** le jeton de rafraîchissement est
 * révoqué côté `auth-service` : sans cela, un jeton volé resterait utilisable
 * pendant huit heures après la déconnexion.
 */
export async function POST(): Promise<NextResponse> {
  const refresh = await effacerSession();
  if (refresh) await deconnecter(refresh);
  return NextResponse.json({ ok: true });
}
