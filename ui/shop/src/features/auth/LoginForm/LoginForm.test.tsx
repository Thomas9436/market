import userEvent from "@testing-library/user-event";
import { installerFetch, renderWithSession, screen, unProfil, waitFor } from "@/test/renderWithSession";
import { LoginForm } from "./LoginForm";

// Le doublet de `next/navigation` est posé par jest.setup.ts : on récupère le
// routeur qu'il rend, pour vérifier qu'une navigation a bien été demandée.
const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: () => { push: jest.Mock };
};
const navigation = useRouter();

describe("LoginForm", () => {

  it("envoie les identifiants au BFF et va au dashboard", async () => {
    const faux = installerFetch({
      "/api/auth/me": { status: 401, corps: { message: "Non connecté." } },
      "/api/auth/login": { status: 200, corps: unProfil() },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<LoginForm />);

    await utilisateur.type(screen.getByLabelText(/adresse email/i), "  analyst@market.test  ");
    await utilisateur.type(screen.getByLabelText(/mot de passe/i), "secret-de-demo");
    await utilisateur.click(screen.getByRole("button", { name: /se connecter/i }));

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/dashboard"));

    const appel = faux.mock.calls.find(([url]) => String(url).includes("/api/auth/login"));
    expect(appel).toBeDefined();
    const corps = JSON.parse((appel?.[1] as RequestInit).body as string);
    // L'email est nettoyé, le mot de passe transmis tel quel.
    expect(corps).toEqual({ email: "analyst@market.test", password: "secret-de-demo" });
    // Et il part en POST dans le corps : jamais dans l'URL, qui finirait dans
    // les journaux du serveur et dans l'historique du navigateur.
    expect(String(appel?.[0])).not.toContain("secret-de-demo");
  });

  it("vide le champ mot de passe après une connexion réussie", async () => {
    installerFetch({
      "/api/auth/me": { status: 401 },
      "/api/auth/login": { status: 200, corps: unProfil() },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<LoginForm />);

    await utilisateur.type(screen.getByLabelText(/adresse email/i), "admin@market.test");
    const motDePasse = screen.getByLabelText(/mot de passe/i);
    await utilisateur.type(motDePasse, "secret-de-demo");
    await utilisateur.click(screen.getByRole("button", { name: /se connecter/i }));

    await waitFor(() => expect(motDePasse).toHaveValue(""));
  });

  it("affiche le message du serveur sans dire quel champ est faux", async () => {
    installerFetch({
      "/api/auth/me": { status: 401 },
      "/api/auth/login": { status: 401, corps: { message: "Email ou mot de passe invalide." } },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<LoginForm />);

    await utilisateur.type(screen.getByLabelText(/adresse email/i), "admin@market.test");
    await utilisateur.type(screen.getByLabelText(/mot de passe/i), "faux");
    await utilisateur.click(screen.getByRole("button", { name: /se connecter/i }));

    const alerte = await screen.findByRole("alert");
    expect(alerte).toHaveTextContent("Email ou mot de passe invalide.");
    // Le message reste indécis sur le champ en cause : l'un ou l'autre.
    expect(alerte.textContent).not.toMatch(/inconnu|incorrect|n'existe pas/i);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("redirige où on le lui demande", async () => {
    installerFetch({
      "/api/auth/me": { status: 401 },
      "/api/auth/login": { status: 200, corps: unProfil() },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<LoginForm redirection="/dashboard/logistique" />);

    await utilisateur.type(screen.getByLabelText(/adresse email/i), "logistics@market.test");
    await utilisateur.type(screen.getByLabelText(/mot de passe/i), "secret-de-demo");
    await utilisateur.click(screen.getByRole("button", { name: /se connecter/i }));

    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledWith("/dashboard/logistique"),
    );
  });

  it("dit qu'il n'existe pas de compte client", () => {
    installerFetch({ "/api/auth/me": { status: 401 } });
    renderWithSession(<LoginForm />);
    // Sans cette phrase, un visiteur chercherait à créer un compte pour
    // commander — la boutique n'en a pas (ADR-009).
    expect(screen.getByText(/pas de compte client/i)).toBeInTheDocument();
  });
});
