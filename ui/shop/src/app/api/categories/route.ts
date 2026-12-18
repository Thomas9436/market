import { NextResponse } from "next/server";
import { listCategories } from "@/services/catalog.service";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json({ items: await listCategories() });
  } catch (err) {
    console.error("[shop] agrégation des catégories impossible", (err as Error).message);
    // Les filtres sont un confort, pas le contenu : une liste vide dégrade
    // proprement l'écran au lieu de le casser.
    return NextResponse.json({ items: [] }, { status: 200 });
  }
}
