import type { Config } from "jest";
import nextJest from "next/jest.js";

// next/jest câble le transformeur SWC de Next : pas de babel à configurer, et
// les composants TSX du App Router se testent tels quels.
const createJestConfig = nextJest({ dir: "./" });

const config: Config = {
  testEnvironment: "jest-environment-jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  // Le build Next (.next/standalone) recopie un package.json de même nom :
  // on l'ignore pour éviter la collision de modules Haste au démarrage de Jest.
  modulePathIgnorePatterns: ["<rootDir>/.next/"],
  collectCoverageFrom: [
    "src/**/*.{ts,tsx}",
    "!src/**/*.types.ts",
    "!src/**/index.ts",
    "!src/app/**/layout.tsx",
  ],
  // 15 s au lieu de 5 : les tests qui saisissent du texte avec `userEvent`
  // simulent chaque frappe, et la suite entière tourne en parallèle. Le défaut
  // les faisait échouer au hasard selon la charge de la machine — un test qui
  // échoue sans raison est pire qu'un test absent.
  testTimeout: 15_000,
  clearMocks: true,
  restoreMocks: true,
};

export default createJestConfig(config);
