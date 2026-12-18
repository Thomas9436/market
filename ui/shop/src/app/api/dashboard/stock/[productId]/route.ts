import { NextResponse } from "next/server";
import { gatewayFetchAsUser } from "@/services/session.server";

export const dynamic = "force-dynamic";

type Contexte = { params: Promise<{ productId: string }> };

const MOTIFS = new Set(["ADJUSTMENT", "RESTOCK", "RETURN"]);

/** `productId` du contrat : entier strictement positif, rien d'autre ne part vers la gateway. */
function identifiant(brut: string): number | undefined {
  return /^[1-9][0-9]{0,8}$/.test(brut) ? Number(brut) : undefined;
}

/** Relaie la réponse du Stock telle quelle : un 403 reste un 403 jusqu'au navigateur. */
async function relayer(reponse: Response): Promise<Response> {
  return new Response(await reponse.text(), {
    status: reponse.status,
    headers: {
      "content-type": reponse.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
}

/**
 * Onglet Logistique — stock d'un produit, entrepôt par entrepôt
 * (`GET /v1/inventory/{productId}` de l'API Stock), avec le jeton de la
 * personne connectée.
 */
export async function GET(_requete: Request, { params }: Contexte): Promise<Response> {
  const productId = identifiant((await params).productId);
  if (!productId) {
    return NextResponse.json({ message: "Identifiant produit invalide." }, { status: 400 });
  }
  return relayer(await gatewayFetchAsUser(`/v1/inventory/${productId}`));
}

/**
 * Ajuste la quantité d'un produit dans UN entrepôt (`PUT /v1/inventory/{productId}`).
 *
 * Le navigateur envoie la `version` de la ligne qu'il a affichée ; elle part en
 * `If-Match` (verrou optimiste du Stock). Si quelqu'un d'autre — une commande,
 * le trafic de démo — a modifié la ligne entre-temps, le Stock répond 412 et
 * l'écran relit le stock au lieu d'écraser une valeur qu'il n'a pas vue.
 *
 * Le rôle n'est PAS vérifié ici : `analyst` voit le formulaire, et c'est le
 * Stock qui lui rend son 403 (contrat : `admin`, `logistics`, `service_account`).
 */
export async function PUT(requete: Request, { params }: Contexte): Promise<Response> {
  const productId = identifiant((await params).productId);
  const corps = (await requete.json().catch(() => undefined)) as
    | { warehouseId?: unknown; quantity?: unknown; version?: unknown; reason?: unknown }
    | undefined;

  const { warehouseId, quantity, version, reason } = corps ?? {};
  const entier = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min;
  if (
    !productId ||
    !entier(warehouseId, 1) ||
    !entier(quantity, 0) ||
    (quantity as number) > 1_000_000 ||
    !entier(version, 0) ||
    (reason !== undefined && !MOTIFS.has(String(reason)))
  ) {
    return NextResponse.json(
      { message: "Ajustement invalide : entrepôt, quantité (0 à 1 000 000) et version requis." },
      { status: 400 },
    );
  }

  return relayer(
    await gatewayFetchAsUser(`/v1/inventory/${productId}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": String(version) },
      body: JSON.stringify({
        warehouseId,
        quantity,
        reason: reason ?? "ADJUSTMENT",
        reference: `DASH-${new Date().toISOString().slice(0, 10)}`,
      }),
    }),
  );
}
