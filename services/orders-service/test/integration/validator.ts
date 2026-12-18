import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parse } from "yaml";
import { CONTRACT_PATH } from "./setup.js";

type AddFormats = (instance: Ajv2020) => void;
const addFormats =
  (addFormatsModule as unknown as { default?: AddFormats }).default ??
  (addFormatsModule as unknown as AddFormats);

const spec = parse(readFileSync(CONTRACT_PATH, "utf8")) as Record<string, any>;

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema(spec, "contract");

export function assertMatchesContract(
  openapiPath: string,
  method: string,
  statusCode: number,
  body: unknown,
  contentType = "application/json",
): void {
  const operation = spec.paths?.[openapiPath]?.[method.toLowerCase()];
  if (!operation) throw new Error(`Contrat : ${method} ${openapiPath} inconnu`);
  const response = operation.responses?.[String(statusCode)];
  if (!response) {
    throw new Error(`Contrat : ${method} ${openapiPath} ne documente pas la réponse ${statusCode}`);
  }
  const schemaRef = response.content?.[contentType]?.schema;
  if (!schemaRef) {
    return;
  }
  const validate = ajv.compile({ $schema: "https://json-schema.org/draft/2020-12/schema", ...schemaRef, components: spec.components });
  if (!validate(body)) {
    const details = (validate.errors ?? [])
      .map((e) => `  - ${e.instancePath || "(racine)"} ${e.message}`)
      .join("\n");
    throw new Error(
      `Réponse NON CONFORME au contrat (${method} ${openapiPath} ${statusCode}) :\n${details}\n` +
        `Reçu : ${JSON.stringify(body).slice(0, 400)}`,
    );
  }
}
