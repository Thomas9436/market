"use client";

import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/hooks/useSession";
import { IconeChevron, IconeCompte } from "@/features/layout/Header/icons";
import * as styles from "./AccountMenu.styles";
import type { AccountMenuProps } from "./AccountMenu.types";

function initialesDe(nom: string): string {
  const mots = nom.split(/[\s@._-]+/).filter(Boolean);
  return (mots.slice(0, 2).map((m) => m[0]).join("") || "?").toUpperCase();
}

/**
 * Coin « compte » de l'en-tête. Trois états, et un seul vient du serveur :
 *
 *  - en attente (`!pret`) : rien n'est affiché. Montrer « Connexion » puis le
 *    remplacer par un nom une demi-seconde plus tard fait clignoter l'en-tête
 *    sur chaque page.
 *  - visiteur : un bouton de connexion.
 *  - connecté : une pastille d'initiales qui ouvre un menu — mon compte, mes
 *    commandes, le dashboard si le serveur l'autorise, la déconnexion.
 *
 * Le menu se ferme au clic dehors et à la touche Échap : un menu qui reste
 * ouvert derrière la page suivante est le genre de détail qui se remarque
 * pendant une démo.
 */
export function AccountMenu({ compact = false }: AccountMenuProps): React.JSX.Element | null {
  const { moi, pret, connecte, onglets, deconnecter } = useSession();
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    const auClic = (evenement: MouseEvent): void => {
      if (!zone.current?.contains(evenement.target as Node)) setOuvert(false);
    };
    const auClavier = (evenement: KeyboardEvent): void => {
      if (evenement.key === "Escape") setOuvert(false);
    };
    document.addEventListener("mousedown", auClic);
    document.addEventListener("keydown", auClavier);
    return () => {
      document.removeEventListener("mousedown", auClic);
      document.removeEventListener("keydown", auClavier);
    };
  }, [ouvert]);

  if (!pret) return null;

  if (!connecte) {
    return (
      <NextLink href="/connexion" css={styles.lienConnexion}>
        <IconeCompte />
        Connexion
      </NextLink>
    );
  }

  const seDeconnecter = async (): Promise<void> => {
    setOuvert(false);
    await deconnecter();
    router.push("/");
  };

  const nom = moi?.fullName ?? moi?.email ?? "Utilisateur";
  const prenom = nom.split(" ")[0] ?? nom;

  return (
    <div css={styles.zone} ref={zone}>
      <button
        type="button"
        css={styles.declencheur(ouvert)}
        aria-expanded={ouvert}
        aria-haspopup="menu"
        onClick={() => setOuvert((etat) => !etat)}
      >
        <span css={styles.pastille} aria-hidden>
          {initialesDe(nom)}
        </span>
        {compact ? null : <span css={styles.prenom}>{prenom}</span>}
        <IconeChevron />
      </button>

      {ouvert ? (
        <div css={styles.menu} role="menu" aria-label="Mon compte">
          <div css={styles.entete}>
            <p css={styles.nom}>{nom}</p>
            <p css={styles.email}>{moi?.email}</p>
            <div css={styles.roles}>
              {(moi?.roles ?? []).map((role) => (
                <span key={role} css={styles.role}>
                  {role}
                </span>
              ))}
            </div>
          </div>

          <NextLink href="/compte" css={styles.element} role="menuitem">
            Mon compte et mes commandes
          </NextLink>
          {onglets.length > 0 ? (
            <NextLink href="/dashboard" css={styles.element} role="menuitem">
              Dashboard
            </NextLink>
          ) : null}
          <hr css={styles.separateur} />
          <button type="button" css={styles.element} role="menuitem" onClick={seDeconnecter}>
            Déconnexion
          </button>
        </div>
      ) : null}
    </div>
  );
}
