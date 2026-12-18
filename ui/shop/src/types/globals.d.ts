// Déclarations globales du projet.
//
// Ces imports « à effet de bord » sont la méthode recommandée pour charger des
// augmentations globales. Les mettre dans `compilerOptions.types` du
// tsconfig.json ne marche pas de façon fiable : ce tableau se résout depuis
// `typeRoots` (node_modules/@types/...), et un éditeur dont la racine de
// workspace est un dossier parent ne retrouve pas le paquet.

// Attribut JSX `css` d'Emotion (activé côté compilateur par
// `compiler: { emotion: true }` dans next.config.ts).
import "@emotion/react/types/css-prop";

// Matchers de jest-dom (toBeInTheDocument, toBeDisabled…). Déjà importés à
// l'exécution par jest.setup.ts ; ici c'est pour le typage.
import "@testing-library/jest-dom";
