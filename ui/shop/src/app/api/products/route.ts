// BFF de la boutique : le navigateur parle ICI, et seul ce code parle à la
// gateway (avec le jeton technique). Aucun secret ne quitte le serveur.
import { NextResponse } from "next/server";
import { productNamesByIds, searchProducts } from "@/services/catalog.service";

export const dynamic = "force-dynamic";

function entier(valeur: string | null): number | undefined {
  if (valeur === null) return undefined;
  const n = Number(valeur);
  return Number.isInteger(n) ? n : undefined;
}

export async function GET(request: Request): Promise<NextResponse> {
  const params = new URL(request.url).searchParams;

  // `?ids=6,268,2` : seulement les NOMS, pour nommer les alertes du dashboard.
  // Pas de prix ni de description : un écran qui n'affiche qu'un nom n'a pas
  // besoin du reste, et le BFF ne doit pas servir plus que nécessaire.
  const ids = params.get("ids");
  if (ids !== null) {
    const demandes = ids
      .split(",")
      .map((brut) => Number(brut.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    try {
      return NextResponse.json({ names: await productNamesByIds(demandes) });
    } catch (err) {
      console.error("[shop] noms de produits indisponibles", (err as Error).message);
      // Un nom manquant ne doit pas casser l'écran qui l'affiche : il se
      // rabattra sur l'identifiant.
      return NextResponse.json({ names: {} });
    }
  }

  try {
    const page = await searchProducts({
      text: params.get("text") ?? undefined,
      category: params.get("category") ?? undefined,
      limit: entier(params.get("limit")),
      offset: entier(params.get("offset")),
    });
    return NextResponse.json(page);
  } catch (err) {
    // Le détail reste dans les logs du serveur : le navigateur reçoit un
    // message neutre, sans rien révéler de l'infrastructure.
    console.error("[shop] recherche catalogue impossible", (err as Error).message);
    return NextResponse.json(
      { message: "Catalogue momentanément indisponible." },
      { status: 503 },
    );
  }
}
