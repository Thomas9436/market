import { readFileSync } from "node:fs";
import { basename } from "node:path";

const ROLES = ["admin", "catalog_manager", "analyst", "logistics", "service_account"];
const METHODS = ["get", "put", "post", "delete", "patch"];
const MATRIX_FILE = "CLAUDE.md";
const MATRIX_START = "<!-- RBAC:START -->";
const MATRIX_END = "<!-- RBAC:END -->";
// Le catalogue est en GraphQL : ses droits sont déclarés par la directive
// @requireRoles du contrat, et ont leur propre tableau dans CLAUDE.md.
const GRAPHQL_CONTRACT = "contracts/graphql/catalog.graphql";
const GQL_START = "<!-- RBAC-GQL:START -->";
const GQL_END = "<!-- RBAC-GQL:END -->";

const args = process.argv.slice(2);
const printOnly = args.includes("--print");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error("usage : node ci/check-contracts-rbac.mjs [--print] <fichier.json...>");
  process.exit(2);
}

const problems = [];
const rows = [];
const gqlRows = [];

for (const file of files.sort()) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const service = basename(file).replace(/\.v1\.json$/, "");
  const seen = new Map();

  for (const [route, item] of Object.entries(doc.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const id = op.operationId;
      const where = `${service} ${method.toUpperCase()} ${route}`;

      if (!id) problems.push(`${where} : operationId manquant`);
      else if (seen.has(id)) problems.push(`${where} : operationId « ${id} » déjà utilisé par ${seen.get(id)}`);
      else seen.set(id, where);

      const roles = op["x-required-roles"];
      if (!Array.isArray(roles)) {
        problems.push(`${where} : x-required-roles manquant ou non tableau`);
        continue;
      }
      const unknown = roles.filter((r) => !ROLES.includes(r));
      if (unknown.length) problems.push(`${where} : rôle(s) inconnu(s) ${unknown.join(", ")}`);
      if (new Set(roles).size !== roles.length) problems.push(`${where} : rôle répété`);

      const publicOp = roles.length === 0;
      const securityEmpty = Array.isArray(op.security) && op.security.length === 0;
      if (publicOp && !securityEmpty)
        problems.push(`${where} : opération publique (x-required-roles: []) sans « security: [] » explicite`);
      if (!publicOp && securityEmpty)
        problems.push(`${where} : « security: [] » alors que des rôles sont exigés (${roles.join(", ")})`);

      rows.push({ service, id: id ?? "?", route: `${method.toUpperCase()} ${route}`, roles });
    }
  }
}

// --- Contrat GraphQL ---------------------------------------------------------
// Lecture volontairement simple (aucune dépendance en CI) : le schéma lui-même
// est validé par graphql-js au démarrage du service et par ses tests unitaires
// (services/catalog-service/test/unit/contract.test.ts).
function parseGraphqlContract(file) {
  let sdl;
  try {
    sdl = readFileSync(file, "utf8");
  } catch {
    problems.push(`${file} introuvable : le contrat GraphQL du catalogue est obligatoire`);
    return;
  }
  if (!/directive\s+@requireRoles\s*\(roles:\s*\[Role!\]!\)\s+on\s+FIELD_DEFINITION/.test(sdl)) {
    problems.push(`${file} : la directive @requireRoles n'est pas déclarée`);
  }

  // Commentaires et descriptions retirés : un exemple dans une description ne
  // doit pas être pris pour une déclaration de champ.
  const net = sdl.replace(/"""[\s\S]*?"""/g, "").replace(/^[ \t]*#.*$/gm, "");

  for (const type of ["Query", "Mutation"]) {
    const bloc = net.match(new RegExp(`type\\s+${type}\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!bloc) {
      problems.push(`${file} : type ${type} absent`);
      continue;
    }
    // Un champ commence à une ligne indentée de 2 espaces ; sa déclaration peut
    // courir sur plusieurs lignes (arguments, directive).
    const morceaux = [];
    for (const line of bloc[1].split("\n")) {
      if (/^ {2}[a-zA-Z_][a-zA-Z0-9_]*\s*[(:]/.test(line)) morceaux.push(line);
      else if (morceaux.length > 0) morceaux[morceaux.length - 1] += `\n${line}`;
    }

    const vus = new Set();
    for (const morceau of morceaux) {
      const nom = morceau.match(/^ {2}([a-zA-Z_][a-zA-Z0-9_]*)/)[1];
      const where = `${file} ${type}.${nom}`;
      if (vus.has(nom)) problems.push(`${where} : champ déclaré deux fois`);
      vus.add(nom);

      const directive = morceau.match(/@requireRoles\s*\(\s*roles:\s*\[([^\]]*)\]\s*\)/);
      if (!directive) {
        problems.push(`${where} : @requireRoles manquant (tableau vide = champ public)`);
        continue;
      }
      const roles = directive[1].split(",").map((r) => r.trim()).filter(Boolean);
      const unknown = roles.filter((r) => !ROLES.includes(r));
      if (unknown.length) problems.push(`${where} : rôle(s) inconnu(s) ${unknown.join(", ")}`);
      if (new Set(roles).size !== roles.length) problems.push(`${where} : rôle répété`);
      gqlRows.push({ type: type.toLowerCase(), field: nom, roles });
    }

    if (vus.size === 0) problems.push(`${file} : aucun champ trouvé dans ${type}`);
    // Garde-fou : si un champ échappait au découpage, le compte des directives
    // ne correspondrait plus et la CI le dirait au lieu de l'ignorer.
    const directives = (bloc[1].match(/@requireRoles/g) ?? []).length;
    if (directives !== vus.size) {
      problems.push(
        `${file} : ${vus.size} champ(s) analysé(s) dans ${type} pour ${directives} directive(s) ` +
          "@requireRoles — mise en forme du contrat non reconnue par la CI",
      );
    }
  }
}

parseGraphqlContract(GRAPHQL_CONTRACT);

const fmt = (roles) => (roles.length ? roles.join(", ") : "— *(publique)*");
const table = [
  "| Service | operationId | Route | Rôles autorisés |",
  "|---|---|---|---|",
  ...rows.map((r) => `| \`${r.service}\` | \`${r.id}\` | \`${r.route}\` | ${fmt(r.roles)} |`),
].join("\n");

const gqlTable = [
  "| Type | Champ | Rôles autorisés |",
  "|---|---|---|",
  ...gqlRows.map((r) => `| \`${r.type}\` | \`${r.field}\` | ${fmt(r.roles)} |`),
].join("\n");

if (printOnly) {
  console.log(table);
  console.log(`\n${GQL_START}`);
  console.log(gqlTable);
  console.log(GQL_END);
  process.exit(0);
}

function compareBloc(md, start, end, attendu, quoi) {
  const i = md.indexOf(start);
  const j = md.indexOf(end);
  if (i === -1 || j === -1) {
    problems.push(`${MATRIX_FILE} : repères ${start} / ${end} absents`);
    return;
  }
  if (md.slice(i + start.length, j).trim() !== attendu) {
    problems.push(
      `${MATRIX_FILE} : ${quoi} ne correspond plus aux contrats. ` +
        `Régénérez : bash ci/check-contracts-rbac.sh --print`,
    );
  }
}

try {
  const md = readFileSync(MATRIX_FILE, "utf8");
  compareBloc(md, MATRIX_START, MATRIX_END, table, "la matrice RBAC des API REST");
  compareBloc(md, GQL_START, GQL_END, gqlTable, "le tableau RBAC de l'API GraphQL");
} catch {
  problems.push(`${MATRIX_FILE} illisible`);
}

console.log(
  `${rows.length} opérations REST examinées dans ${files.length} contrat(s), ` +
    `${gqlRows.length} champs GraphQL dans ${GRAPHQL_CONTRACT}.`,
);
if (problems.length) {
  console.error(`\n${problems.length} problème(s) :`);
  for (const p of problems) console.error(`  ✖ ${p}`);
  process.exit(1);
}
console.log("✔ x-required-roles et @requireRoles présents partout, rôles connus,");
console.log("✔ routes publiques explicites, tableaux RBAC de CLAUDE.md conformes aux contrats.");
