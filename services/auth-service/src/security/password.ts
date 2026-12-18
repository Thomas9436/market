import bcrypt from "bcrypt";
import { env } from "../config/env.js";

// Le CHECK de auth.users impose un hash bcrypt : changer d'algorithme (argon2…)
// demanderait de modifier le schéma.
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, env().BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// Hash jetable, comparé quand l'email est inconnu : sans cela, une réponse plus
// rapide révélerait que le compte n'existe pas (attaque temporelle).
const DUMMY_HASH = "$2b$12$CwTycUXWue0Thq9StjUM0uJ8DaQySjN3cCh8iQz0Tq6Q9Qq3q3q3q";

export async function wasteTimeLikeVerify(plain: string): Promise<void> {
  try {
    await bcrypt.compare(plain, DUMMY_HASH);
  } catch {
    /* le hash factice peut être rejeté selon la version : le temps est déjà passé */
  }
}
