"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Input } from "@/design-system";
import { useSession } from "@/hooks/useSession";
import * as styles from "./LoginForm.styles";
import type { LoginFormProps } from "./LoginForm.types";

/**
 * Connexion d'un utilisateur interne. Le mot de passe part en POST vers le BFF
 * (`/api/auth/login`), qui appelle la gateway : il ne transite jamais dans une
 * URL, n'est pas gardé dans l'état après l'envoi, et le jeton rendu n'arrive
 * même pas jusqu'ici — il est posé dans un cookie `httpOnly` par le serveur.
 *
 * La boutique n'a pas de compte client (ADR-009) : cette page sert à ouvrir le
 * **dashboard**, pas à acheter. On le dit, plutôt que de laisser croire à un
 * espace client.
 */
export function LoginForm({ redirection = "/dashboard" }: LoginFormProps): React.JSX.Element {
  const { connecter } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | undefined>(undefined);
  const [envoi, setEnvoi] = useState(false);

  const soumettre = async (evenement: React.FormEvent): Promise<void> => {
    evenement.preventDefault();
    setErreur(undefined);
    setEnvoi(true);
    try {
      await connecter(email.trim(), motDePasse);
      // On oublie le mot de passe dès que possible, même si le composant est
      // sur le point d'être démonté.
      setMotDePasse("");
      router.push(redirection);
    } catch (err) {
      setErreur((err as Error).message);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form css={styles.form} onSubmit={soumettre} noValidate>
      {erreur ? (
        <p css={styles.erreur} role="alert">
          {erreur}
        </p>
      ) : null}

      <Input
        label="Adresse email"
        type="email"
        name="email"
        autoComplete="username"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Input
        label="Mot de passe"
        type="password"
        name="password"
        autoComplete="current-password"
        required
        value={motDePasse}
        onChange={(e) => setMotDePasse(e.target.value)}
      />

      <Button type="submit" variant="primary" block loading={envoi}>
        Se connecter
      </Button>

      <p css={styles.aide}>
        Comptes internes uniquement : il n&apos;existe pas de compte client sur cette
        boutique. Les identifiants de démonstration sont dans{" "}
        <code>secrets/SECRETS.md</code> (jamais dans le dépôt).
      </p>
    </form>
  );
}
