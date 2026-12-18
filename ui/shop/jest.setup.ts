// Matchers RTL (toBeInTheDocument, toHaveTextContent…) pour tous les tests.
import "@testing-library/jest-dom";

/**
 * `useRouter` et `usePathname` du App Router exigent un routeur monté, qui
 * n'existe pas sous Jest : sans ce doublet, rendre un composant qui navigue
 * (l'en-tête, les onglets du dashboard) échoue avec
 * « expected app router to be mounted ».
 *
 * Les fonctions sont des `jest.fn()` : un test peut donc vérifier qu'une
 * navigation a bien été demandée, au lieu de seulement ne pas planter.
 */
export const navigation = {
  push: jest.fn(),
  replace: jest.fn(),
  refresh: jest.fn(),
  back: jest.fn(),
  forward: jest.fn(),
  prefetch: jest.fn(),
};

jest.mock("next/navigation", () => ({
  useRouter: () => navigation,
  // Chemin par défaut : la racine. Un test d'onglet le surcharge au besoin.
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  redirect: jest.fn(),
  notFound: jest.fn(),
}));
