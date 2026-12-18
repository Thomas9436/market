import userEvent from "@testing-library/user-event";
import {
  installerFetch,
  renderWithSession,
  screen,
  unProfil,
  waitFor,
  within,
} from "@/test/renderWithSession";
import { AccountMenu } from "./AccountMenu";

const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: () => { push: jest.Mock };
};
const navigation = useRouter();

describe("AccountMenu", () => {
  it("n'affiche rien avant de savoir qui est connecté", () => {
    installerFetch({ "/api/auth/me": { status: 401 } });
    const { container } = renderWithSession(<AccountMenu />);
    // Afficher « Connexion » puis le remplacer par un nom ferait clignoter
    // l'en-tête sur chaque page.
    expect(container).toBeEmptyDOMElement();
  });

  it("propose la connexion quand le serveur répond « personne n\'est connecté »", async () => {
    // Forme actuelle de /api/auth/me : 200 { connected: false }. L\'absence de
    // session n\'est pas une erreur, et n\'a donc pas à en écrire une dans la
    // console du navigateur sur chaque page publique.
    installerFetch({ "/api/auth/me": { status: 200, corps: { connected: false } } });
    renderWithSession(<AccountMenu />);

    const lien = await screen.findByRole("link", { name: /connexion/i });
    expect(lien).toHaveAttribute("href", "/connexion");
  });

  it("ouvre un menu avec le nom, les rôles, le compte et le dashboard", async () => {
    installerFetch({ "/api/auth/me": { status: 200, corps: unProfil() } });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<AccountMenu />);

    // Fermé, le menu ne doit rien laisser filtrer d'autre que le prénom.
    const declencheur = await screen.findByRole("button", { expanded: false });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await utilisateur.click(declencheur);

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Alice Analyste")).toBeInTheDocument();
    expect(within(menu).getByText("analyst")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /mon compte/i })).toHaveAttribute(
      "href",
      "/compte",
    );
    expect(within(menu).getByRole("menuitem", { name: /dashboard/i })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("se referme avec la touche Échap", async () => {
    installerFetch({ "/api/auth/me": { status: 200, corps: unProfil() } });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<AccountMenu />);

    await utilisateur.click(await screen.findByRole("button", { expanded: false }));
    expect(await screen.findByRole("menu")).toBeInTheDocument();

    await utilisateur.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("n'offre pas le dashboard à un rôle sans aucun onglet", async () => {
    installerFetch({
      "/api/auth/me": {
        status: 200,
        corps: unProfil({ roles: ["service_account"], allowedTabs: [] }),
      },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<AccountMenu />);

    await utilisateur.click(await screen.findByRole("button", { expanded: false }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("service_account")).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: /dashboard/i })).not.toBeInTheDocument();
    // Ce n'est pas le contrôle d'accès : forcer /dashboard donnerait un 403 sur
    // les données. C'est de la courtoisie.
  });

  it("déconnecte puis ramène à la vitrine", async () => {
    const faux = installerFetch({
      "/api/auth/me": { status: 200, corps: unProfil() },
      "/api/auth/logout": { status: 200, corps: {} },
    });
    const utilisateur = userEvent.setup({ delay: null });
    renderWithSession(<AccountMenu />);

    await utilisateur.click(await screen.findByRole("button", { expanded: false }));
    await utilisateur.click(await screen.findByRole("menuitem", { name: /déconnexion/i }));

    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/"));
    const appel = faux.mock.calls.find(([url]) => String(url).includes("/api/auth/logout"));
    expect((appel?.[1] as RequestInit).method).toBe("POST");
    // Le profil disparaît : c'est le serveur qui efface le cookie, la page ne
    // fait que cesser de l'afficher.
    expect(await screen.findByRole("link", { name: /connexion/i })).toBeInTheDocument();
  });

  it("n'affiche que les initiales en mode compact", async () => {
    installerFetch({ "/api/auth/me": { status: 200, corps: unProfil() } });
    renderWithSession(<AccountMenu compact />);

    // « Alice Analyste » -> AA, et pas le prénom à côté.
    expect(await screen.findByText("AA")).toBeInTheDocument();
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
  });
});
