"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Me, TabName } from "@/services/auth.types";
import type { SessionState } from "./useSession.types";

/**
 * Qui est connecté, vu du NAVIGATEUR.
 *
 * Le jeton n'est pas ici et ne peut pas y être : il vit dans un cookie
 * `httpOnly`, illisible depuis la page (ADR-011). Ce contexte ne détient donc
 * qu'un **profil**, et ce profil vient du serveur (`GET /api/auth/me`, qui
 * relaie `GET /v1/me` d'`auth-service`).
 *
 * Conséquence utile : la page ne peut pas se mentir à elle-même. Modifier
 * `allowedTabs` dans la console du navigateur ferait apparaître un onglet, et
 * cet onglet recevrait un **403** du service appelé. Masquer n'est jamais le
 * contrôle.
 */
const SessionContext = createContext<SessionState | undefined>(undefined);

export function SessionProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [moi, setMoi] = useState<Me | undefined>(undefined);
  const [pret, setPret] = useState(false);

  const relire = useCallback(async (): Promise<Me | undefined> => {
    try {
      const res = await fetch("/api/auth/me", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      // La route répond 200 { connected: false } quand personne n'est
      // connecté : l'absence de session n'est pas une erreur. On accepte
      // encore un 401 (ancienne forme) pour ne rien casser.
      const corps = res.ok ? ((await res.json()) as Me & { connected?: boolean }) : undefined;
      const profil = corps && corps.connected !== false ? corps : undefined;
      setMoi(profil);
      return profil;
    } catch {
      setMoi(undefined);
      return undefined;
    } finally {
      setPret(true);
    }
  }, []);

  useEffect(() => {
    void relire();
  }, [relire]);

  const connecter = useCallback(
    async (email: string, password: string): Promise<Me> => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const corps = (await res.json().catch(() => ({}))) as Me & { message?: string };
      if (!res.ok) throw new Error(corps.message ?? "Connexion impossible.");
      setMoi(corps);
      setPret(true);
      return corps;
    },
    [],
  );

  const deconnecter = useCallback(async (): Promise<void> => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setMoi(undefined);
  }, []);

  const valeur = useMemo<SessionState>(
    () => ({
      moi,
      pret,
      connecte: moi !== undefined,
      onglets: moi?.allowedTabs ?? [],
      peutVoir: (onglet: TabName) => (moi?.allowedTabs ?? []).includes(onglet),
      connecter,
      deconnecter,
      relire,
    }),
    [moi, pret, connecter, deconnecter, relire],
  );

  return <SessionContext.Provider value={valeur}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const contexte = useContext(SessionContext);
  if (!contexte) throw new Error("useSession doit être utilisé dans un SessionProvider.");
  return contexte;
}
