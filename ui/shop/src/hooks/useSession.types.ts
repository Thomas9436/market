import type { Me, TabName } from "@/services/auth.types";

export interface SessionState {
  /** Profil courant, ou `undefined` pour un visiteur anonyme. */
  moi?: Me;
  /** Faux tant que `GET /api/auth/me` n'a pas répondu (évite un clignotement). */
  pret: boolean;
  connecte: boolean;
  /** Onglets autorisés, **calculés par le serveur** (jamais déduits ici). */
  onglets: TabName[];
  peutVoir: (onglet: TabName) => boolean;
  connecter: (email: string, password: string) => Promise<Me>;
  deconnecter: () => Promise<void>;
  relire: () => Promise<Me | undefined>;
}
