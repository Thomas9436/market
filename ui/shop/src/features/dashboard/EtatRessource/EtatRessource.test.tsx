import { renderWithTheme, screen } from "@/test/renderWithTheme";
import { EtatRessource } from "./EtatRessource";

describe("EtatRessource", () => {
  it("affiche le 403 TEL QUEL, en disant que le refus vient du serveur", () => {
    // C'est la démonstration attendue par le sujet : un rôle insuffisant doit
    // voir le refus, pas un écran vide.
    renderWithTheme(
      <EtatRessource chargement={false} erreur={{ status: 403, message: "Rôle insuffisant." }} />,
    );

    const alerte = screen.getByRole("alert");
    expect(alerte).toHaveTextContent("HTTP 403");
    expect(alerte).toHaveTextContent("Rôle insuffisant.");
    expect(alerte).toHaveTextContent(/refus rendu par le serveur/i);
  });

  it("explique le 503 par un relevé pas encore publié, sans afficher de zéro", () => {
    renderWithTheme(
      <EtatRessource chargement={false} erreur={{ status: 503, message: "Relevé absent." }} />,
    );

    const alerte = screen.getByRole("alert");
    expect(alerte).toHaveTextContent("HTTP 503");
    expect(alerte).toHaveTextContent(/consumption/);
    // Et il DIT pourquoi il n'affiche pas zéro : un graphique à plat
    // ressemblerait à une mesure.
    expect(alerte).toHaveTextContent(/zéros qui passeraient pour une mesure/i);
  });

  it("annonce une perte de session sur 401", () => {
    renderWithTheme(
      <EtatRessource chargement={false} erreur={{ status: 401, message: "Non connecté." }} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/15 minutes/);
  });

  it("montre une attente pendant le chargement, et rien d'autre", () => {
    renderWithTheme(<EtatRessource chargement />);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
  });

  it("ne rend rien quand tout va bien", () => {
    const { container } = renderWithTheme(<EtatRessource chargement={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("propose de réessayer quand l'appelant sait recharger", async () => {
    const recharger = jest.fn();
    renderWithTheme(
      <EtatRessource
        chargement={false}
        erreur={{ status: 0, message: "Serveur injoignable." }}
        recharger={recharger}
      />,
    );

    screen.getByRole("button", { name: "Réessayer" }).click();
    expect(recharger).toHaveBeenCalledTimes(1);
  });
});
