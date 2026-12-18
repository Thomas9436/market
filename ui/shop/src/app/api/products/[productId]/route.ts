import { NextResponse } from "next/server";
import { getProduct } from "@/services/catalog.service";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ productId: string }> },
): Promise<NextResponse> {
  const { productId } = await context.params;
  const id = Number(productId);

  if (!Number.isInteger(id) || id < 1) {
    return NextResponse.json({ message: "Identifiant produit invalide." }, { status: 400 });
  }

  try {
    const produit = await getProduct(id);
    if (!produit) {
      return NextResponse.json({ message: "Produit introuvable." }, { status: 404 });
    }
    return NextResponse.json(produit);
  } catch (err) {
    console.error("[shop] fiche produit impossible", (err as Error).message);
    return NextResponse.json(
      { message: "Catalogue momentanément indisponible." },
      { status: 503 },
    );
  }
}
