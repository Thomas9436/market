import { NextResponse } from "next/server";
import { getAvailability } from "@/services/stock.service";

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
  // getAvailability ne lève jamais : une vitrine s'affiche même Stock éteint.
  return NextResponse.json(await getAvailability(id));
}
